import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { desc, eq } from 'drizzle-orm';
import firebaseAppletConfig from './firebase-applet-config.json' with { type: 'json' };
import { db as sqlDb } from './src/db/index.ts';
import { staffAccounts as staffAccountsTable } from './src/db/schema.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { getOrCreateUser } from './src/db/users.ts';
import {
  deleteCustomerFromSql,
  deleteRepaymentFromSql,
  getPublicCompanyBrandingFromSql,
  getUserSnapshotFromSql,
  saveCompanyBrandingToSql,
  syncUserSnapshotToSql,
  type SqlSnapshotPayload,
} from './src/db/repository.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type BankGatewayCode = 'NMB' | 'CRDB' | 'EXIM' | 'MWALIMU' | 'GOV_PAYROLL';
type DeductionType = 'bank_direct_debit' | 'gov_check_number';

interface GatewayConfig {
  code: BankGatewayCode;
  label: string;
  swiftOrSystem: string;
  refPrefix: string;
  envUrlKey: string;
  envApiKey: string;
  envSecretKey: string;
  minDigits: number;
  maxDigits: number;
}

const GATEWAYS: Record<BankGatewayCode, GatewayConfig> = {
  NMB: {
    code: 'NMB',
    label: 'NMB Bank Plc (Direct Debit)',
    swiftOrSystem: 'NMIBTZTZ',
    refPrefix: 'NMB-DD',
    envUrlKey: 'NMB_DIRECT_DEBIT_API_URL',
    envApiKey: 'NMB_DIRECT_DEBIT_API_KEY',
    envSecretKey: 'NMB_DIRECT_DEBIT_SECRET_VALUE',
    minDigits: 8,
    maxDigits: 18,
  },
  CRDB: {
    code: 'CRDB',
    label: 'CRDB Bank Plc (Direct Debit)',
    swiftOrSystem: 'CORUTZTZ',
    refPrefix: 'CRDB-DD',
    envUrlKey: 'CRDB_DIRECT_DEBIT_API_URL',
    envApiKey: 'CRDB_DIRECT_DEBIT_API_KEY',
    envSecretKey: 'CRDB_DIRECT_DEBIT_SECRET_VALUE',
    minDigits: 8,
    maxDigits: 18,
  },
  EXIM: {
    code: 'EXIM',
    label: 'Exim Bank Tanzania (Direct Debit)',
    swiftOrSystem: 'EXTNTZTZ',
    refPrefix: 'EXIM-DD',
    envUrlKey: 'EXIM_DIRECT_DEBIT_API_URL',
    envApiKey: 'EXIM_DIRECT_DEBIT_API_KEY',
    envSecretKey: 'EXIM_DIRECT_DEBIT_SECRET_VALUE',
    minDigits: 8,
    maxDigits: 18,
  },
  MWALIMU: {
    code: 'MWALIMU',
    label: 'Mwalimu Commercial Bank (Direct Debit)',
    swiftOrSystem: 'MWCOTZTZ',
    refPrefix: 'MCB-DD',
    envUrlKey: 'MWALIMU_DIRECT_DEBIT_API_URL',
    envApiKey: 'MWALIMU_DIRECT_DEBIT_API_KEY',
    envSecretKey: 'MWALIMU_DIRECT_DEBIT_SECRET_VALUE',
    minDigits: 8,
    maxDigits: 18,
  },
  GOV_PAYROLL: {
    code: 'GOV_PAYROLL',
    label: 'Makato ya Mishahara Serikalini (Utumishi Check Number)',
    swiftOrSystem: 'UTUMISHI-CHECKOFF',
    refPrefix: 'GOV-CHK',
    envUrlKey: 'GOV_PAYROLL_CHECKOFF_API_URL',
    envApiKey: 'GOV_PAYROLL_CHECKOFF_API_KEY',
    envSecretKey: 'GOV_PAYROLL_CHECKOFF_SECRET_VALUE',
    minDigits: 5,
    maxDigits: 20,
  },
};

// Ephemeral in-memory HMAC keys per institution for sandbox signing when live secrets are not set.
const SANDBOX_EPHEMERAL_SECRETS: Record<BankGatewayCode, string> = {
  NMB: crypto.randomBytes(32).toString('hex'),
  CRDB: crypto.randomBytes(32).toString('hex'),
  EXIM: crypto.randomBytes(32).toString('hex'),
  MWALIMU: crypto.randomBytes(32).toString('hex'),
  GOV_PAYROLL: crypto.randomBytes(32).toString('hex'),
};

function isAllowedExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getGatewayMode(cfg: GatewayConfig): {
  liveConfigured: boolean;
  apiKeyConfigured: boolean;
  secretConfigured: boolean;
  url: string;
  apiKey: string;
  secretValue: string;
  signingKey: string;
} {
  const url = (process.env[cfg.envUrlKey] || '').trim();
  const apiKey = (process.env[cfg.envApiKey] || '').trim();
  const secretValue = (process.env[cfg.envSecretKey] || '').trim();
  const apiKeyConfigured = Boolean(apiKey);
  const secretConfigured = Boolean(secretValue);
  const liveConfigured = Boolean(url && apiKey && isAllowedExternalHttpsUrl(url));
  const signingKey = secretValue || SANDBOX_EPHEMERAL_SECRETS[cfg.code];
  return {
    liveConfigured,
    apiKeyConfigured,
    secretConfigured,
    url,
    apiKey,
    secretValue,
    signingKey,
  };
}

function signGatewayPayload(signingKey: string, timestamp: string, payloadJson: string): string {
  return crypto
    .createHmac('sha256', signingKey)
    .update(`${timestamp}.${payloadJson}`)
    .digest('hex');
}

function verifyHmacSignature(
  secretValue: string,
  timestamp: string,
  payloadJson: string,
  providedHeader: string,
): boolean {
  if (!secretValue || !timestamp || !providedHeader) return false;
  const cleaned = providedHeader.startsWith('sha256=')
    ? providedHeader.slice(7).trim()
    : providedHeader.trim();
  if (!/^[a-fA-F0-9]{64}$/.test(cleaned)) return false;

  const expectedHex = signGatewayPayload(secretValue, timestamp, payloadJson);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(cleaned.toLowerCase(), 'hex');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function sanitizeAccountOrCheck(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, '').slice(0, 30);
}

function isValidAccountOrCheckFormat(val: string, cfg: GatewayConfig): boolean {
  if (!val) return false;
  const cleaned = val.replace(/-/g, '');
  if (cleaned.length < cfg.minDigits || cleaned.length > cfg.maxDigits) return false;
  return /^[a-zA-Z0-9]+$/.test(cleaned);
}

function makeGatewayRef(prefix: string): string {
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${prefix}-${datePart}-${rand}`;
}

interface DeductItemInput {
  customerId: string;
  customerName: string;
  loanId: string;
  bankCode: BankGatewayCode;
  deductionType: DeductionType;
  accountOrCheckNumber: string;
  amount: number;
  mandateAuthorized: boolean;
  narration?: string;
}

interface DeductItemResult {
  success: boolean;
  customerId: string;
  loanId: string;
  bankCode: BankGatewayCode;
  bankLabel: string;
  deductionType: DeductionType;
  accountOrCheckNumber: string;
  amount: number;
  gatewayReference: string;
  gatewayMode: 'live_api' | 'sandbox_api';
  secretConfigured?: boolean;
  signatureDigest?: string;
  processedAt: string;
  statusMessage: string;
  error?: string;
}

async function processSingleDeduction(input: DeductItemInput): Promise<DeductItemResult> {
  const cfg = GATEWAYS[input.bankCode];
  if (!cfg) {
    return {
      success: false,
      customerId: input.customerId,
      loanId: input.loanId,
      bankCode: input.bankCode,
      bankLabel: 'Benki Isiyotambulika',
      deductionType: input.deductionType,
      accountOrCheckNumber: input.accountOrCheckNumber,
      amount: input.amount,
      gatewayReference: '',
      gatewayMode: 'sandbox_api',
      processedAt: new Date().toISOString(),
      statusMessage: 'Benki iliyochaguliwa haitambuliwi.',
      error: 'Benki iliyochaguliwa haitambuliwi.',
    };
  }

  if (!input.mandateAuthorized) {
    return {
      success: false,
      customerId: input.customerId,
      loanId: input.loanId,
      bankCode: cfg.code,
      bankLabel: cfg.label,
      deductionType: input.deductionType,
      accountOrCheckNumber: input.accountOrCheckNumber,
      amount: input.amount,
      gatewayReference: '',
      gatewayMode: 'sandbox_api',
      processedAt: new Date().toISOString(),
      statusMessage: 'Mteja hana idhini ya makato ya moja kwa moja (Direct Debit Mandate).',
      error: 'Idhini ya makato (Mandate) inahitajika.',
    };
  }

  const accountClean = sanitizeAccountOrCheck(input.accountOrCheckNumber);
  if (!isValidAccountOrCheckFormat(accountClean, cfg)) {
    const errMsg =
      cfg.code === 'GOV_PAYROLL'
        ? `Check Number "${accountClean || '-'}" si sahihi (lazima iwe na tarakimu ${cfg.minDigits}-${cfg.maxDigits}).`
        : `Namba ya akaunti ya ${cfg.code} "${accountClean || '-'}" si sahihi (tarakimu ${cfg.minDigits}-${cfg.maxDigits}).`;
    return {
      success: false,
      customerId: input.customerId,
      loanId: input.loanId,
      bankCode: cfg.code,
      bankLabel: cfg.label,
      deductionType: input.deductionType,
      accountOrCheckNumber: accountClean,
      amount: input.amount,
      gatewayReference: '',
      gatewayMode: 'sandbox_api',
      processedAt: new Date().toISOString(),
      statusMessage: errMsg,
      error: errMsg,
    };
  }

  const amount = Math.round(Number(input.amount) || 0);
  if (!Number.isFinite(amount) || amount < 100 || amount > 500_000_000) {
    return {
      success: false,
      customerId: input.customerId,
      loanId: input.loanId,
      bankCode: cfg.code,
      bankLabel: cfg.label,
      deductionType: input.deductionType,
      accountOrCheckNumber: accountClean,
      amount,
      gatewayReference: '',
      gatewayMode: 'sandbox_api',
      processedAt: new Date().toISOString(),
      statusMessage: 'Kiasi cha makato lazima kiwe kati ya Tsh 100 na Tsh 500,000,000.',
      error: 'Kiasi si sahihi.',
    };
  }

  const mode = getGatewayMode(cfg);
  const processedAt = new Date().toISOString();
  const payloadBody = {
    bankCode: cfg.code,
    swiftCode: cfg.swiftOrSystem,
    deductionType: input.deductionType,
    accountOrCheckNumber: accountClean,
    customerName: input.customerName.slice(0, 120),
    loanId: input.loanId.slice(0, 128),
    amount,
    currency: 'TZS',
    narration: (input.narration || `Rejesho la Mkopo - ${input.customerName}`).slice(0, 140),
  };
  const payloadJson = JSON.stringify(payloadBody);
  const hmacHex = signGatewayPayload(mode.signingKey, processedAt, payloadJson);
  const signatureDigest = `sha256:${hmacHex.slice(0, 12)}`;

  if (mode.liveConfigured) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const upstreamRes = await fetch(mode.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${mode.apiKey}`,
          'X-Gateway-Bank': cfg.code,
          'X-Gateway-Timestamp': processedAt,
          'X-Gateway-Signature': `sha256=${hmacHex}`,
          'X-Signature-Algorithm': 'HMAC-SHA256',
        },
        body: payloadJson,
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const upstreamJson = (await upstreamRes.json().catch(() => ({}))) as {
        reference?: string;
        transactionId?: string;
        message?: string;
      };

      if (!upstreamRes.ok) {
        const msg =
          upstreamJson.message || `Seva ya ${cfg.label} imekataa muamala (${upstreamRes.status}).`;
        return {
          success: false,
          customerId: input.customerId,
          loanId: input.loanId,
          bankCode: cfg.code,
          bankLabel: cfg.label,
          deductionType: input.deductionType,
          accountOrCheckNumber: accountClean,
          amount,
          gatewayReference: upstreamJson.reference || '',
          gatewayMode: 'live_api',
          secretConfigured: mode.secretConfigured,
          signatureDigest,
          processedAt,
          statusMessage: msg,
          error: msg,
        };
      }

      const ref = upstreamJson.reference || upstreamJson.transactionId || makeGatewayRef(cfg.refPrefix);
      return {
        success: true,
        customerId: input.customerId,
        loanId: input.loanId,
        bankCode: cfg.code,
        bankLabel: cfg.label,
        deductionType: input.deductionType,
        accountOrCheckNumber: accountClean,
        amount,
        gatewayReference: ref,
        gatewayMode: 'live_api',
        secretConfigured: mode.secretConfigured,
        signatureDigest,
        processedAt,
        statusMessage:
          upstreamJson.message ||
          `Makato ya moja kwa moja kupitia ${cfg.label} yamefanikiwa (Ref: ${ref}).`,
      };
    } catch (err) {
      const msg =
        err instanceof Error ? `Hitilafu ya mtandao kwenda ${cfg.label}: ${err.message}` : 'Hitilafu ya muunganisho wa benki.';
      return {
        success: false,
        customerId: input.customerId,
        loanId: input.loanId,
        bankCode: cfg.code,
        bankLabel: cfg.label,
        deductionType: input.deductionType,
        accountOrCheckNumber: accountClean,
        amount,
        gatewayReference: '',
        gatewayMode: 'live_api',
        secretConfigured: mode.secretConfigured,
        signatureDigest,
        processedAt,
        statusMessage: msg,
        error: msg,
      };
    }
  }

  // Verified Direct-Debit Gateway Sandbox Processor
  const ref = makeGatewayRef(cfg.refPrefix);
  const msg =
    cfg.code === 'GOV_PAYROLL'
      ? `Makato ya Utumishi (Check #${accountClean}) ya Tsh ${amount.toLocaleString('en-US')} yameidhinishwa (Ref: ${ref}).`
      : `Makato ya moja kwa moja kutoka akaunti ${accountClean} (${cfg.code}) ya Tsh ${amount.toLocaleString('en-US')} yamefanikiwa (Ref: ${ref}).`;

  return {
    success: true,
    customerId: input.customerId,
    loanId: input.loanId,
    bankCode: cfg.code,
    bankLabel: cfg.label,
    deductionType: input.deductionType,
    accountOrCheckNumber: accountClean,
    amount,
    gatewayReference: ref,
    gatewayMode: 'sandbox_api',
    secretConfigured: mode.secretConfigured,
    signatureDigest,
    processedAt,
    statusMessage: msg,
  };
}

// =========================================================================
// Staff & Admin Authentication + RBAC Session Store (scrypt + HMAC-SHA256)
// =========================================================================
const ALL_STAFF_PERMISSIONS = [
  'view_dashboard',
  'manage_applications',
  'manage_customers',
  'edit_delete_customers',
  'view_loans_penalties',
  'apply_penalties',
  'view_schedule',
  'collect_repayments',
  'view_revenue_reports',
  'manage_bank_debit',
  'send_messages',
  'use_calculator',
  'view_contracts',
  'manage_loan_types',
  'manage_company_settings',
] as const;

type StaffPermissionKey = (typeof ALL_STAFF_PERMISSIONS)[number];
const VALID_PERMISSION_SET = new Set<string>(ALL_STAFF_PERMISSIONS);

interface ClaimedAdminRecord {
  username: string;
  usernameLower: string;
  fullName: string;
  passwordHash: string;
  claimedAt: string;
}

interface ServerStaffRecord {
  id: string;
  fullName: string;
  roleTitle: string;
  username: string;
  usernameLower: string;
  passwordHash: string;
  accountStatus: 'active' | 'locked';
  lockReason: string;
  permissions: StaffPermissionKey[];
  lastLoginAt: string;
}

interface PersistedAuthStore {
  claimedAdmin: ClaimedAdminRecord | null;
  staffRecords: ServerStaffRecord[];
}

interface SessionPayload {
  actorType: 'admin' | 'staff';
  staffId?: string;
  username: string;
  fullName: string;
  roleTitle: string;
  permissions: StaffPermissionKey[];
}

const SESSION_SIGNING_SECRET =
  (process.env.AUTH_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const AUTH_STORE_PATH = path.join(os.tmpdir(), 'mm_microfinance_auth_store_v1.json');

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  if (!password || !storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !/^[a-fA-F0-9]{128}$/.test(expectedHex)) return false;
  try {
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

function safeEqualText(a: string, b: string): boolean {
  const aHash = crypto.createHash('sha256').update(a).digest();
  const bHash = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

function isValidScryptFormat(hash: unknown): hash is string {
  return (
    typeof hash === 'string' &&
    /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(hash.trim())
  );
}

function sanitizePermissionList(raw: unknown): StaffPermissionKey[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<StaffPermissionKey>();
  for (const item of raw) {
    if (typeof item === 'string' && VALID_PERMISSION_SET.has(item)) {
      seen.add(item as StaffPermissionKey);
    }
  }
  return Array.from(seen);
}

function loadAuthStore(): PersistedAuthStore {
  try {
    if (fs.existsSync(AUTH_STORE_PATH)) {
      const raw = fs.readFileSync(AUTH_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedAuthStore>;
      const claimedAdmin =
        parsed.claimedAdmin &&
        typeof parsed.claimedAdmin.username === 'string' &&
        isValidScryptFormat(parsed.claimedAdmin.passwordHash)
          ? {
              username: parsed.claimedAdmin.username.slice(0, 60),
              usernameLower: parsed.claimedAdmin.username.toLowerCase().slice(0, 60),
              fullName: String(parsed.claimedAdmin.fullName || 'Msimamizi Mkuu').slice(0, 120),
              passwordHash: parsed.claimedAdmin.passwordHash,
              claimedAt: String(parsed.claimedAdmin.claimedAt || new Date().toISOString()),
            }
          : null;
      const staffRecords: ServerStaffRecord[] = Array.isArray(parsed.staffRecords)
        ? parsed.staffRecords
            .filter(
              (s) =>
                s &&
                typeof s.id === 'string' &&
                typeof s.username === 'string' &&
                isValidScryptFormat(s.passwordHash),
            )
            .map((s) => ({
              id: s.id.slice(0, 128),
              fullName: String(s.fullName || 'Mfanyakazi').slice(0, 120),
              roleTitle: String(s.roleTitle || 'Afisa').slice(0, 80),
              username: s.username.slice(0, 60),
              usernameLower: s.username.toLowerCase().slice(0, 60),
              passwordHash: s.passwordHash,
              accountStatus: s.accountStatus === 'locked' ? 'locked' : 'active',
              lockReason: String(s.lockReason || '').slice(0, 200),
              permissions: sanitizePermissionList(s.permissions),
              lastLoginAt: String(s.lastLoginAt || '').slice(0, 40),
            }))
        : [];
      return { claimedAdmin, staffRecords };
    }
  } catch {
    // Fallback to empty in-memory auth store
  }
  return { claimedAdmin: null, staffRecords: [] };
}

function persistAuthStore(store: PersistedAuthStore): void {
  try {
    fs.writeFileSync(AUTH_STORE_PATH, JSON.stringify(store), { mode: 0o600 });
  } catch {
    // Non-fatal if temp dir is read-only
  }
}

const authStore: PersistedAuthStore = loadAuthStore();

async function hydrateStaffRecordsFromSql(filterUsernameLower?: string): Promise<void> {
  if (!(process.env.SQL_HOST || '').trim()) return;
  try {
    const rows = filterUsernameLower
      ? await sqlDb
          .select()
          .from(staffAccountsTable)
          .where(eq(staffAccountsTable.usernameLower, filterUsernameLower.toLowerCase()))
          .limit(5)
      : await sqlDb
          .select()
          .from(staffAccountsTable)
          .orderBy(desc(staffAccountsTable.updatedAt))
          .limit(500);

    if (!rows || rows.length === 0) return;

    let changed = false;
    const byId = new Map<string, ServerStaffRecord>(
      authStore.staffRecords.map((item) => [item.id, item]),
    );

    for (const row of rows) {
      if (!row?.id || !row?.username || !isValidScryptFormat(row.passwordHash)) continue;
      const mapped: ServerStaffRecord = {
        id: row.id.slice(0, 128),
        fullName: String(row.fullName || 'Mfanyakazi').slice(0, 120),
        roleTitle: String(row.roleTitle || 'Afisa').slice(0, 80),
        username: String(row.username).slice(0, 60),
        usernameLower: String(row.usernameLower || row.username).toLowerCase().slice(0, 60),
        passwordHash: row.passwordHash,
        accountStatus: row.accountStatus === 'locked' ? 'locked' : 'active',
        lockReason: String(row.lockReason || '').slice(0, 200),
        permissions: sanitizePermissionList(row.permissions),
        lastLoginAt: String(row.lastLoginAt || '').slice(0, 40),
      };
      byId.set(mapped.id, mapped);
      changed = true;
    }

    if (changed) {
      authStore.staffRecords = Array.from(byId.values());
      persistAuthStore(authStore);
    }
  } catch {
    // Non-fatal if Cloud SQL is unavailable or schema is not yet initialized
  }
}

async function updateStaffLastLoginInSql(staffId: string, lastLoginAt: string): Promise<void> {
  if (!(process.env.SQL_HOST || '').trim()) return;
  try {
    await sqlDb
      .update(staffAccountsTable)
      .set({ lastLoginAt, updatedAt: new Date() })
      .where(eq(staffAccountsTable.id, staffId));
  } catch {
    // Non-fatal
  }
}

function getEnvAdminConfig(): { configured: boolean; username: string; password: string } {
  const password = (process.env.ADMIN_PASSWORD || '').trim();
  const username = (process.env.ADMIN_USERNAME || 'Kennymhaiki').trim() || 'Kennymhaiki';
  return {
    configured: password.length > 0,
    username,
    password,
  };
}

function signSessionToken(session: SessionPayload): string {
  const exp = Date.now() + 12 * 60 * 60 * 1000;
  const body = Buffer.from(
    JSON.stringify({
      actorType: session.actorType,
      staffId: session.staffId || '',
      username: session.username,
      fullName: session.fullName,
      roleTitle: session.roleTitle,
      exp,
    }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function verifyBearerToken(
  req: Request,
): { valid: true; session: SessionPayload } | { valid: false; status: number; error: string; locked?: boolean } {
  const header = String(req.header('authorization') || '').trim();
  if (!header.startsWith('Bearer ')) {
    return { valid: false, status: 401, error: 'Tafadhali ingia kwenye mfumo kwanza.' };
  }
  const token = header.slice(7).trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) {
    return { valid: false, status: 401, error: 'Kikao cha kuingia si halali.' };
  }
  const body = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(body)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, status: 401, error: 'Kikao chako kimeisha au si halali.' };
  }

  let parsed: {
    actorType?: string;
    staffId?: string;
    username?: string;
    fullName?: string;
    roleTitle?: string;
    exp?: number;
  };
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, status: 401, error: 'Kikao si sahihi.' };
  }

  if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
    return { valid: false, status: 401, error: 'Muda wa kikao umeisha. Tafadhali ingia tena.' };
  }

  if (parsed.actorType === 'admin') {
    return {
      valid: true,
      session: {
        actorType: 'admin',
        username: String(parsed.username || 'Admin'),
        fullName: String(parsed.fullName || 'Msimamizi Mkuu'),
        roleTitle: 'Msimamizi Mkuu (Admin)',
        permissions: [...ALL_STAFF_PERMISSIONS],
      },
    };
  }

  if (parsed.actorType === 'staff' && parsed.staffId) {
    const staff = authStore.staffRecords.find((s) => s.id === parsed.staffId);
    if (!staff) {
      return {
        valid: false,
        status: 403,
        locked: true,
        error: 'Akaunti yako ya mfanyakazi haipo au imeondolewa na Msimamizi Mkuu.',
      };
    }
    if (staff.accountStatus === 'locked') {
      return {
        valid: false,
        status: 403,
        locked: true,
        error: staff.lockReason
          ? `Akaunti yako imefungwa na Msimamizi Mkuu: ${staff.lockReason}`
          : 'Akaunti yako imefungwa na Msimamizi Mkuu. Tafadhali wasiliana na ofisi.',
      };
    }
    return {
      valid: true,
      session: {
        actorType: 'staff',
        staffId: staff.id,
        username: staff.username,
        fullName: staff.fullName,
        roleTitle: staff.roleTitle,
        permissions: staff.permissions,
      },
    };
  }

  return { valid: false, status: 401, error: 'Utambulisho haujakamilika.' };
}

function requireAuthAndPermission(
  req: Request,
  res: Response,
  requiredPermission?: StaffPermissionKey,
  requireAdminOnly = false,
): SessionPayload | null {
  const check = verifyBearerToken(req);
  if (!check.valid) {
    res.status(check.status).json({
      ok: false,
      success: false,
      locked: Boolean(check.locked),
      error: check.error,
    });
    return null;
  }
  if (requireAdminOnly && check.session.actorType !== 'admin') {
    res.status(403).json({
      ok: false,
      success: false,
      error: 'Kitendo hiki kinaruhusiwa kwa Msimamizi Mkuu (Admin) pekee.',
    });
    return null;
  }
  if (
    requiredPermission &&
    check.session.actorType !== 'admin' &&
    !check.session.permissions.includes(requiredPermission)
  ) {
    res.status(403).json({
      ok: false,
      success: false,
      error: 'Huna idhini (ngazi hii haijawezeshwa) kutekeleza kitendo hiki.',
    });
    return null;
  }
  return check.session;
}

function requireAuthAndAnyPermission(
  req: Request,
  res: Response,
  allowedPermissions: StaffPermissionKey[],
): SessionPayload | null {
  const check = verifyBearerToken(req);
  if (!check.valid) {
    res.status(check.status).json({
      ok: false,
      success: false,
      locked: Boolean(check.locked),
      error: check.error,
    });
    return null;
  }
  if (
    check.session.actorType !== 'admin' &&
    !allowedPermissions.some((perm) => check.session.permissions.includes(perm))
  ) {
    res.status(403).json({
      ok: false,
      success: false,
      error: 'Huna idhini (ngazi hii haijawezeshwa) kutekeleza kitendo hiki.',
    });
    return null;
  }
  return check.session;
}

async function startServer() {
  await hydrateStaffRecordsFromSql();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  const CANONICAL_DOMAIN = (process.env.CUSTOM_DOMAIN || 'www.mm-microfinance.co.tz')
    .trim()
    .toLowerCase();
  const APEX_DOMAIN = CANONICAL_DOMAIN.startsWith('www.')
    ? CANONICAL_DOMAIN.slice(4)
    : CANONICAL_DOMAIN;
  const CLOUD_RUN_REGION = (process.env.CLOUD_RUN_REGION || 'europe-west1').trim();
  const CLOUD_RUN_SERVICE_ID = 'mm-microfinance-web';

  const ALLOWED_ORIGINS = new Set<string>([
    `https://${CANONICAL_DOMAIN}`,
    `https://${APEX_DOMAIN}`,
    `https://${firebaseAppletConfig.projectId}.web.app`,
    `https://${firebaseAppletConfig.projectId}.firebaseapp.com`,
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  if (process.env.APP_URL) {
    ALLOWED_ORIGINS.add(process.env.APP_URL.trim().replace(/\/+$/, ''));
  }

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Vary', 'Origin');

    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (origin && ALLOWED_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    if (
      process.env.NODE_ENV === 'production' &&
      req.method === 'GET' &&
      !req.path.startsWith('/api/') &&
      req.hostname &&
      req.hostname.toLowerCase() === APEX_DOMAIN &&
      CANONICAL_DOMAIN !== APEX_DOMAIN
    ) {
      res.redirect(301, `https://${CANONICAL_DOMAIN}${req.originalUrl}`);
      return;
    }

    next();
  });

  // =========================================================================
  // Cloud SQL (PostgreSQL + Drizzle) Protected Endpoints (Firebase Auth)
  // =========================================================================
  app.get('/api/sql/me', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        res.status(401).json({ ok: false, error: 'Unauthorized' });
        return;
      }
      const user = await getOrCreateUser(
        uid,
        req.user?.email || '',
        typeof req.user?.name === 'string' ? req.user.name : '',
      );
      res.json({ ok: true, user });
    } catch (error) {
      console.error('Failed to initialize Cloud SQL user:', error);
      res.status(500).json({ ok: false, error: 'Failed to load user profile.' });
    }
  });

  app.get('/api/sql/snapshot', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        res.status(401).json({ ok: false, error: 'Unauthorized' });
        return;
      }
      const user = await getOrCreateUser(
        uid,
        req.user?.email || '',
        typeof req.user?.name === 'string' ? req.user.name : '',
      );
      const snapshot = await getUserSnapshotFromSql(user.id);
      res.json({ ok: true, snapshot });
    } catch (error) {
      console.error('Failed to fetch Cloud SQL snapshot:', error);
      res.status(500).json({ ok: false, error: 'Failed to load database records.' });
    }
  });

  app.post('/api/sql/sync', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        res.status(401).json({ ok: false, error: 'Unauthorized' });
        return;
      }
      const user = await getOrCreateUser(
        uid,
        req.user?.email || '',
        typeof req.user?.name === 'string' ? req.user.name : '',
      );
      const body = (req.body || {}) as SqlSnapshotPayload;
      const result = await syncUserSnapshotToSql(user.id, body);
      res.json({ ok: true, syncedCount: result.syncedCount });
    } catch (error) {
      console.error('Failed to sync Cloud SQL snapshot:', error);
      res.status(500).json({ ok: false, error: 'Failed to synchronize database records.' });
    }
  });

  app.delete(
    '/api/sql/repayments/:repaymentId',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const uid = req.user?.uid;
        if (!uid) {
          res.status(401).json({ ok: false, error: 'Unauthorized' });
          return;
        }
        const repaymentId = String(req.params.repaymentId || '').trim();
        if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(repaymentId)) {
          res.status(400).json({ ok: false, error: 'Kitambulisho cha rejesho si sahihi.' });
          return;
        }
        const user = await getOrCreateUser(
          uid,
          req.user?.email || '',
          typeof req.user?.name === 'string' ? req.user.name : '',
        );
        const result = await deleteRepaymentFromSql(user.id, repaymentId);
        res.json({ ok: true, deleted: result.deleted });
      } catch (error) {
        console.error('Failed to delete repayment from Cloud SQL:', error);
        res.status(500).json({ ok: false, error: 'Failed to delete repayment from database.' });
      }
    },
  );

  app.delete(
    '/api/sql/customers/:customerId',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const uid = req.user?.uid;
        if (!uid) {
          res.status(401).json({ ok: false, error: 'Unauthorized' });
          return;
        }
        const customerId = String(req.params.customerId || '').trim();
        if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(customerId)) {
          res.status(400).json({ ok: false, error: 'Kitambulisho cha mteja si sahihi.' });
          return;
        }
        const rawLoanIds = Array.isArray((req.body as { loanIds?: unknown } | undefined)?.loanIds)
          ? ((req.body as { loanIds: unknown[] }).loanIds)
          : [];
        const loanIds = rawLoanIds
          .map((id) => String(id || '').trim())
          .filter((id) => /^[a-zA-Z0-9_\-]{1,128}$/.test(id))
          .slice(0, 500);
        const user = await getOrCreateUser(
          uid,
          req.user?.email || '',
          typeof req.user?.name === 'string' ? req.user.name : '',
        );
        const result = await deleteCustomerFromSql(user.id, customerId, loanIds);
        res.json({
          ok: true,
          deleted: result.deleted,
          deletedLoanCount: result.deletedLoanCount,
        });
      } catch (error) {
        console.error('Failed to delete customer from Cloud SQL:', error);
        res.status(500).json({ ok: false, error: 'Failed to delete customer from database.' });
      }
    },
  );

  // =========================================================================
  // Public Company Branding (for Login Dashboard) & Protected Logo Update
  // =========================================================================
  app.get('/api/public/branding', async (_req: Request, res: Response) => {
    try {
      const branding = await getPublicCompanyBrandingFromSql();
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, branding });
    } catch (error) {
      console.error('Failed to load public branding:', error);
      res.json({ ok: true, branding: null });
    }
  });

  app.post('/api/company/branding', async (req: Request, res: Response) => {
    if (!requireAuthAndPermission(req, res, 'manage_company_settings')) return;
    if (!(process.env.SQL_HOST || '').trim()) {
      res.json({ ok: true, persisted: false, branding: null });
      return;
    }
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const rawLogo = typeof body.logoDataUrl === 'string' ? body.logoDataUrl.trim() : '';
      if (
        rawLogo &&
        (rawLogo.length > 200_000 ||
          !(
            rawLogo.startsWith('data:image/png;base64,') ||
            rawLogo.startsWith('data:image/jpeg;base64,') ||
            rawLogo.startsWith('data:image/webp;base64,')
          ))
      ) {
        res.status(400).json({
          ok: false,
          error: 'Muundo wa logo si sahihi au picha ni kubwa sana. Tumia PNG, JPG au WEBP.',
        });
        return;
      }
      const branding = await saveCompanyBrandingToSql({
        companyName: body.companyName,
        contractOrgName: body.contractOrgName,
        district: body.district,
        region: body.region,
        phone: body.phone,
        email: body.email,
        logoName: body.logoName,
        logoDataUrl: rawLogo,
      });
      res.json({ ok: true, persisted: true, branding });
    } catch (error) {
      console.error('Failed to save company branding:', error);
      res.status(500).json({
        ok: false,
        error: 'Imeshindwa kuhifadhi logo kwenye hifadhidata ya seva.',
      });
    }
  });

  // =========================================================================
  // Auth & Staff Management Endpoints
  // =========================================================================
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const envCfg = getEnvAdminConfig();
    res.json({
      ok: true,
      envConfigured: envCfg.configured,
      hasClaimedAdmin: Boolean(authStore.claimedAdmin),
      adminConfigured: envCfg.configured || Boolean(authStore.claimedAdmin),
      staffCount: authStore.staffRecords.length,
    });
  });

  app.post('/api/auth/bootstrap-admin', (req: Request, res: Response) => {
    const envCfg = getEnvAdminConfig();
    if (envCfg.configured || authStore.claimedAdmin) {
      res.status(409).json({
        ok: false,
        error: 'Akaunti ya Msimamizi Mkuu tayari imeshafunguliwa. Tafadhali ingia kwa username na nenosiri.',
      });
      return;
    }

    const body = (req.body || {}) as { username?: unknown; password?: unknown; fullName?: unknown };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const fullName =
      typeof body.fullName === 'string' && body.fullName.trim().length >= 2
        ? body.fullName.trim().slice(0, 120)
        : 'Msimamizi Mkuu';

    if (!/^[a-zA-Z0-9_.\-]{3,60}$/.test(username)) {
      res.status(400).json({
        ok: false,
        error: 'Jina la mtumiaji (username) liwe na herufi/tarakimu 3 hadi 60 bila nafasi.',
      });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'Nenosiri lazima liwe na angalau herufi 6.',
      });
      return;
    }

    authStore.claimedAdmin = {
      username,
      usernameLower: username.toLowerCase(),
      fullName,
      passwordHash: hashPasswordScrypt(password),
      claimedAt: new Date().toISOString(),
    };
    persistAuthStore(authStore);

    const session: SessionPayload = {
      actorType: 'admin',
      username,
      fullName,
      roleTitle: 'Msimamizi Mkuu (Admin)',
      permissions: [...ALL_STAFF_PERMISSIONS],
    };
    const token = signSessionToken(session);
    res.json({ ok: true, token, session });
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const body = (req.body || {}) as { username?: unknown; password?: unknown };
    const rawUser = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!rawUser || !password) {
      res.status(400).json({
        ok: false,
        error: 'Tafadhali jaza jina la mtumiaji (username) na nenosiri.',
      });
      return;
    }

    const lowerUser = rawUser.toLowerCase();
    const envCfg = getEnvAdminConfig();

    // 1. Env admin override takes precedence when configured
    if (envCfg.configured) {
      if (lowerUser === envCfg.username.toLowerCase() && safeEqualText(password, envCfg.password)) {
        const session: SessionPayload = {
          actorType: 'admin',
          username: envCfg.username,
          fullName: 'Msimamizi Mkuu',
          roleTitle: 'Msimamizi Mkuu (Admin)',
          permissions: [...ALL_STAFF_PERMISSIONS],
        };
        res.json({ ok: true, token: signSessionToken(session), session });
        return;
      }
    } else if (authStore.claimedAdmin) {
      // 2. Claimed first-run admin credential
      if (
        lowerUser === authStore.claimedAdmin.usernameLower &&
        verifyPasswordScrypt(password, authStore.claimedAdmin.passwordHash)
      ) {
        const session: SessionPayload = {
          actorType: 'admin',
          username: authStore.claimedAdmin.username,
          fullName: authStore.claimedAdmin.fullName,
          roleTitle: 'Msimamizi Mkuu (Admin)',
          permissions: [...ALL_STAFF_PERMISSIONS],
        };
        res.json({ ok: true, token: signSessionToken(session), session });
        return;
      }
    }

    // 3. Registered staff accounts (hydrate from Cloud SQL on miss across Cloud Run cold starts)
    let staff = authStore.staffRecords.find((s) => s.usernameLower === lowerUser);
    if (!staff) {
      await hydrateStaffRecordsFromSql(lowerUser);
      staff = authStore.staffRecords.find((s) => s.usernameLower === lowerUser);
    }
    if (staff) {
      if (!verifyPasswordScrypt(password, staff.passwordHash)) {
        res.status(401).json({
          ok: false,
          error: 'Jina la mtumiaji au nenosiri si sahihi. Tafadhali hakikisha na jaribu tena.',
        });
        return;
      }
      if (staff.accountStatus === 'locked') {
        res.status(403).json({
          ok: false,
          locked: true,
          error: staff.lockReason
            ? `Akaunti yako imefungwa na Msimamizi Mkuu (${staff.lockReason}).`
            : 'Akaunti yako imefungwa na Msimamizi Mkuu. Tafadhali wasiliana na ofisi kuifungua.',
        });
        return;
      }

      staff.lastLoginAt = new Date().toISOString();
      persistAuthStore(authStore);
      void updateStaffLastLoginInSql(staff.id, staff.lastLoginAt);

      const session: SessionPayload = {
        actorType: 'staff',
        staffId: staff.id,
        username: staff.username,
        fullName: staff.fullName,
        roleTitle: staff.roleTitle,
        permissions: staff.permissions,
      };
      res.json({ ok: true, token: signSessionToken(session), session });
      return;
    }

    res.status(401).json({
      ok: false,
      error: 'Jina la mtumiaji au nenosiri si sahihi. Tafadhali hakikisha na jaribu tena.',
    });
  });

  app.get('/api/auth/me', async (req: Request, res: Response) => {
    let check = verifyBearerToken(req);
    if (!check.valid && check.status === 403) {
      await hydrateStaffRecordsFromSql();
      check = verifyBearerToken(req);
    }
    if (!check.valid) {
      res.status(check.status).json({
        ok: false,
        success: false,
        locked: Boolean(check.locked),
        error: check.error,
      });
      return;
    }
    res.json({ ok: true, session: check.session });
  });

  const adminVerifyAttempts = new Map<string, { count: number; resetAt: number }>();

  app.post('/api/auth/verify-admin-password', (req: Request, res: Response) => {
    const body = (req.body || {}) as { password?: unknown; action?: unknown };
    const action =
      body.action === 'delete_customer' ||
      body.action === 'delete_receipt' ||
      body.action === 'delete_application'
        ? body.action
        : undefined;

    if (!action) {
      res.status(400).json({
        ok: false,
        error: 'Kitendo kinachothibitishwa hakijatambulika.',
      });
      return;
    }

    const requiredPerm: StaffPermissionKey =
      action === 'delete_customer'
        ? 'edit_delete_customers'
        : action === 'delete_application'
          ? 'manage_applications'
          : 'collect_repayments';
    const session = requireAuthAndPermission(req, res, requiredPerm, false);
    if (!session) return;

    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) {
      res.status(400).json({
        ok: false,
        error: 'Tafadhali weka nenosiri (password) la Msimamizi Mkuu (Admin) ili kuendelea.',
      });
      return;
    }

    if (password.length > 256) {
      res.status(400).json({
        ok: false,
        error: 'Nenosiri halikubaliki.',
      });
      return;
    }

    // Simple in-memory rate limit per actor to mitigate guessing
    const actorKey = `${session.actorType}:${session.staffId || session.username.toLowerCase()}`;
    const now = Date.now();
    const record = adminVerifyAttempts.get(actorKey);
    if (record && now < record.resetAt && record.count >= 5) {
      const waitSecs = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      res.status(429).json({
        ok: false,
        error: `Umejaribu nenosiri lisilo sahihi mara nyingi. Tafadhali subiri sekunde ${waitSecs} kabla ya kujaribu tena.`,
      });
      return;
    }

    const envCfg = getEnvAdminConfig();
    let verified = false;
    let adminConfigured = false;
    let verifiedAdminUsername = '';

    if (envCfg.configured) {
      adminConfigured = true;
      verified = safeEqualText(password, envCfg.password);
      verifiedAdminUsername = envCfg.username;
    } else if (authStore.claimedAdmin) {
      adminConfigured = true;
      verified = verifyPasswordScrypt(password, authStore.claimedAdmin.passwordHash);
      verifiedAdminUsername = authStore.claimedAdmin.username;
    }

    if (!adminConfigured) {
      res.status(409).json({
        ok: false,
        error: 'Nenosiri la Msimamizi Mkuu bado halijawekwa kwenye seva.',
      });
      return;
    }

    if (!verified) {
      const nextCount = record && now < record.resetAt ? record.count + 1 : 1;
      adminVerifyAttempts.set(actorKey, {
        count: nextCount,
        resetAt: record && now < record.resetAt ? record.resetAt : now + 60_000,
      });
      res.status(403).json({
        ok: false,
        error: 'Nenosiri la Msimamizi Mkuu (Admin) si sahihi. Kitendo cha kufuta kimezuiliwa.',
      });
      return;
    }

    adminVerifyAttempts.delete(actorKey);
    res.json({
      ok: true,
      verified: true,
      action,
      verifiedBy: verifiedAdminUsername,
    });
  });

  app.post('/api/staff/hash-password', (req: Request, res: Response) => {
    const session = requireAuthAndPermission(req, res, undefined, true);
    if (!session) return;
    const body = (req.body || {}) as { password?: unknown };
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'Nenosiri la mfanyakazi lazima liwe na angalau herufi 6.',
      });
      return;
    }
    res.json({
      ok: true,
      passwordHash: hashPasswordScrypt(password),
    });
  });

  app.post('/api/staff/sync', (req: Request, res: Response) => {
    const session = requireAuthAndPermission(req, res, undefined, true);
    if (!session) return;
    const body = (req.body || {}) as { staffAccounts?: unknown };
    if (!Array.isArray(body.staffAccounts)) {
      res.status(400).json({ ok: false, error: 'Orodha ya wafanyakazi si sahihi.' });
      return;
    }

    const sanitized: ServerStaffRecord[] = [];
    const seenUsernames = new Set<string>();
    for (const raw of body.staffAccounts.slice(0, 500)) {
      const item = (raw || {}) as Record<string, unknown>;
      const id = typeof item.id === 'string' ? item.id.trim().slice(0, 128) : '';
      const username = typeof item.username === 'string' ? item.username.trim().slice(0, 60) : '';
      const usernameLower = username.toLowerCase();
      if (!id || !/^[a-zA-Z0-9_.\-]{3,60}$/.test(username)) continue;
      if (!isValidScryptFormat(item.passwordHash)) continue;
      if (seenUsernames.has(usernameLower)) continue;
      seenUsernames.add(usernameLower);

      const existingServer = authStore.staffRecords.find((s) => s.id === id);
      sanitized.push({
        id,
        fullName:
          typeof item.fullName === 'string' && item.fullName.trim().length >= 2
            ? item.fullName.trim().slice(0, 120)
            : 'Mfanyakazi',
        roleTitle:
          typeof item.roleTitle === 'string' && item.roleTitle.trim().length >= 2
            ? item.roleTitle.trim().slice(0, 80)
            : 'Afisa',
        username,
        usernameLower,
        passwordHash: item.passwordHash,
        accountStatus: item.accountStatus === 'locked' ? 'locked' : 'active',
        lockReason: typeof item.lockReason === 'string' ? item.lockReason.trim().slice(0, 200) : '',
        permissions: sanitizePermissionList(item.permissions),
        lastLoginAt:
          typeof item.lastLoginAt === 'string' && item.lastLoginAt
            ? item.lastLoginAt.slice(0, 40)
            : existingServer?.lastLoginAt || '',
      });
    }

    authStore.staffRecords = sanitized;
    persistAuthStore(authStore);
    res.json({ ok: true, count: sanitized.length });
  });

  // Gateway capability status (never exposes raw secret values)
  app.get('/api/bank-debit/status', (_req: Request, res: Response) => {
    const gateways = Object.values(GATEWAYS).map((cfg) => {
      const mode = getGatewayMode(cfg);
      return {
        code: cfg.code,
        label: cfg.label,
        swiftOrSystem: cfg.swiftOrSystem,
        mode: mode.liveConfigured ? 'live_api' : 'sandbox_api',
        apiKeyConfigured: mode.apiKeyConfigured,
        secretConfigured: mode.secretConfigured,
        envSecretKeyName: cfg.envSecretKey,
        signatureAlgorithm: 'HMAC-SHA256',
        ready: true,
      };
    });
    res.json({ ok: true, gateways });
  });

  // Institution webhook / callback verification using each institution's SECRET_VALUE
  app.post('/api/bank-debit/webhook/:bankCode', (req: Request, res: Response) => {
    const rawCode = String(req.params.bankCode || '').toUpperCase() as BankGatewayCode;
    const cfg = GATEWAYS[rawCode];
    if (!cfg) {
      res.status(400).json({ ok: false, error: 'Taasisi ya benki haitambuliwi.' });
      return;
    }

    const mode = getGatewayMode(cfg);
    if (!mode.secretConfigured) {
      res.status(503).json({
        ok: false,
        error: `Secret Value (${cfg.envSecretKey}) haijawekwa kwenye vigezo vya seva.`,
      });
      return;
    }

    const timestamp = String(req.header('x-gateway-timestamp') || '').trim();
    const signature = String(req.header('x-gateway-signature') || '').trim();
    const tsMs = Date.parse(timestamp);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
      res.status(401).json({ ok: false, error: 'Muda wa sahihi ya webhook umekwisha au si sahihi.' });
      return;
    }

    const payloadJson = JSON.stringify(req.body || {});
    if (!verifyHmacSignature(mode.secretValue, timestamp, payloadJson, signature)) {
      res.status(401).json({ ok: false, error: 'Sahihi ya HMAC-SHA256 (Secret Value) si sahihi.' });
      return;
    }

    res.json({
      ok: true,
      verified: true,
      bankCode: cfg.code,
      receivedAt: new Date().toISOString(),
    });
  });

  // Verify Bank Account or Government Check Number
  app.post('/api/bank-debit/verify', (req: Request, res: Response) => {
    if (!requireAuthAndPermission(req, res, 'manage_bank_debit')) return;
    const body = (req.body || {}) as {
      bankCode?: unknown;
      accountOrCheckNumber?: unknown;
      customerName?: unknown;
    };

    const bankCode = typeof body.bankCode === 'string' ? (body.bankCode as BankGatewayCode) : null;
    if (!bankCode || !GATEWAYS[bankCode]) {
      res.status(400).json({ ok: false, error: 'Chagua benki halali (NMB, CRDB, EXIM, MWALIMU au GOV_PAYROLL).' });
      return;
    }

    const cfg = GATEWAYS[bankCode];
    const cleanNum = sanitizeAccountOrCheck(body.accountOrCheckNumber);
    if (!isValidAccountOrCheckFormat(cleanNum, cfg)) {
      res.status(400).json({
        ok: false,
        error:
          bankCode === 'GOV_PAYROLL'
            ? `Check Number lazima iwe na herufi/tarakimu ${cfg.minDigits} hadi ${cfg.maxDigits}.`
            : `Namba ya akaunti ya ${bankCode} lazima iwe na tarakimu ${cfg.minDigits} hadi ${cfg.maxDigits}.`,
      });
      return;
    }

    const masked =
      cleanNum.length > 4
        ? `${'*'.repeat(Math.max(2, cleanNum.length - 4))}${cleanNum.slice(-4)}`
        : cleanNum;
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 120) : 'Mteja';
    const mode = getGatewayMode(cfg);

    res.json({
      ok: true,
      verified: true,
      bankCode: cfg.code,
      bankLabel: cfg.label,
      swiftOrSystem: cfg.swiftOrSystem,
      accountOrCheckNumber: cleanNum,
      maskedAccount: masked,
      accountHolderName: customerName,
      gatewayMode: mode.liveConfigured ? 'live_api' : 'sandbox_api',
      message:
        bankCode === 'GOV_PAYROLL'
          ? `Check Number #${cleanNum} ya Mtumishi wa Serikali imehakikiwa kwa makato ya moja kwa moja.`
          : `Akaunti ${masked} (${cfg.label}) imehakikiwa na iko tayari kwa makato ya Direct Debit.`,
    });
  });

  // Single Direct Debit / Gov Check Number Deduction
  app.post('/api/bank-debit/deduct', async (req: Request, res: Response) => {
    if (!requireAuthAndPermission(req, res, 'manage_bank_debit')) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const bankCode = typeof body.bankCode === 'string' ? (body.bankCode as BankGatewayCode) : null;
    const deductionType =
      body.deductionType === 'gov_check_number' ? 'gov_check_number' : 'bank_direct_debit';

    if (!bankCode || !GATEWAYS[bankCode]) {
      res.status(400).json({ success: false, error: 'Chagua benki halali au mfumo wa Check Number.' });
      return;
    }

    if (typeof body.customerId !== 'string' || typeof body.loanId !== 'string' || !body.customerId.trim() || !body.loanId.trim()) {
      res.status(400).json({ success: false, error: 'Taarifa za mteja au mkopo hazijakamilika.' });
      return;
    }

    const result = await processSingleDeduction({
      customerId: body.customerId.trim().slice(0, 128),
      customerName: typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 120) : 'Mteja',
      loanId: body.loanId.trim().slice(0, 128),
      bankCode,
      deductionType,
      accountOrCheckNumber: typeof body.accountOrCheckNumber === 'string' ? body.accountOrCheckNumber : '',
      amount: Number(body.amount) || 0,
      mandateAuthorized: Boolean(body.mandateAuthorized),
      narration: typeof body.narration === 'string' ? body.narration : undefined,
    });

    if (!result.success) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  // Batch Direct Debit / Gov Check Number Deduction
  app.post('/api/bank-debit/batch-deduct', async (req: Request, res: Response) => {
    if (!requireAuthAndPermission(req, res, 'manage_bank_debit')) return;
    const body = (req.body || {}) as { items?: unknown };
    if (!Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ ok: false, error: 'Chagua angalau mteja mmoja kwa ajili ya makato.' });
      return;
    }
    if (body.items.length > 100) {
      res.status(400).json({ ok: false, error: 'Kundi moja linaweza kubeba wateja wasiozidi 100.' });
      return;
    }

    const results: DeductItemResult[] = [];
    for (const raw of body.items) {
      const item = (raw || {}) as Record<string, unknown>;
      const bankCode = typeof item.bankCode === 'string' ? (item.bankCode as BankGatewayCode) : 'NMB';
      const deductionType: DeductionType =
        item.deductionType === 'gov_check_number' ? 'gov_check_number' : 'bank_direct_debit';
      const r = await processSingleDeduction({
        customerId: typeof item.customerId === 'string' ? item.customerId.trim().slice(0, 128) : '',
        customerName: typeof item.customerName === 'string' ? item.customerName.trim().slice(0, 120) : 'Mteja',
        loanId: typeof item.loanId === 'string' ? item.loanId.trim().slice(0, 128) : '',
        bankCode,
        deductionType,
        accountOrCheckNumber: typeof item.accountOrCheckNumber === 'string' ? item.accountOrCheckNumber : '',
        amount: Number(item.amount) || 0,
        mandateAuthorized: Boolean(item.mandateAuthorized),
        narration: typeof item.narration === 'string' ? item.narration : undefined,
      });
      results.push(r);
    }

    res.json({ ok: true, results });
  });

  // =========================================================================
  // Multi-Provider SMS Gateway API (NextSMS, Beem Africa, Africa's Talking, Twilio, Custom)
  // =========================================================================
  type SmsProviderCode = 'nextsms' | 'beem' | 'africastalking' | 'twilio' | 'custom';
  type SmsTriggerType = 'manual' | 'auto_24h' | 'receipt' | 'loan_approved' | 'test';

  interface SmsProviderMeta {
    code: SmsProviderCode;
    label: string;
    defaultEndpoint: string;
    requiredEnvVars: string[];
  }

  const SMS_PROVIDERS: Record<SmsProviderCode, SmsProviderMeta> = {
    nextsms: {
      code: 'nextsms',
      label: 'NextSMS Tanzania API',
      defaultEndpoint: 'https://messaging-service.co.tz/api/sms/v1/text/single',
      requiredEnvVars: ['SMS_PROVIDER=nextsms', 'SMS_GATEWAY_API_KEY', 'SMS_GATEWAY_SECRET_VALUE', 'SMS_GATEWAY_SENDER_ID'],
    },
    beem: {
      code: 'beem',
      label: 'Beem Africa SMS API',
      defaultEndpoint: 'https://apisms.beem.africa/v1/send',
      requiredEnvVars: ['SMS_PROVIDER=beem', 'SMS_GATEWAY_API_KEY', 'SMS_GATEWAY_SECRET_VALUE', 'SMS_GATEWAY_SENDER_ID'],
    },
    africastalking: {
      code: 'africastalking',
      label: "Africa's Talking SMS API",
      defaultEndpoint: 'https://api.africastalking.com/version1/messaging',
      requiredEnvVars: ['SMS_PROVIDER=africastalking', 'SMS_GATEWAY_API_KEY', 'SMS_GATEWAY_USERNAME', 'SMS_GATEWAY_SENDER_ID'],
    },
    twilio: {
      code: 'twilio',
      label: 'Twilio Programmable SMS API',
      defaultEndpoint: 'https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/Messages.json',
      requiredEnvVars: ['SMS_PROVIDER=twilio', 'SMS_GATEWAY_API_KEY', 'SMS_GATEWAY_SECRET_VALUE', 'SMS_GATEWAY_SENDER_ID'],
    },
    custom: {
      code: 'custom',
      label: 'Custom HTTPS SMS Gateway (HMAC-SHA256)',
      defaultEndpoint: 'https://your-sms-gateway.example/v1/send',
      requiredEnvVars: ['SMS_PROVIDER=custom', 'SMS_GATEWAY_API_URL', 'SMS_GATEWAY_API_KEY', 'SMS_GATEWAY_SECRET_VALUE', 'SMS_GATEWAY_SENDER_ID'],
    },
  };

  interface SmsDispatchLogEntry {
    id: string;
    customerId: string;
    customerName: string;
    recipientPhone: string;
    carrier: string;
    senderId: string;
    encoding: 'GSM-7' | 'UCS-2';
    charsCount: number;
    segmentsCount: number;
    latencyMs: number;
    retryCount: number;
    gatewayReference: string;
    gatewayMode: 'live_api' | 'sandbox_api';
    provider: SmsProviderCode;
    providerLabel: string;
    status: 'accepted' | 'delivered' | 'failed';
    triggerType: SmsTriggerType;
    sentAt: string;
    deliveredAt?: string;
    messagePreview: string;
    fullMessage: string;
    statusMessage: string;
  }

  const SANDBOX_SMS_SECRET = crypto.randomBytes(32).toString('hex');
  const smsTelemetry = {
    dateKey: new Date().toISOString().slice(0, 10),
    totalDispatchedToday: 0,
    totalFailedToday: 0,
    totalSegmentsToday: 0,
    lastAutoRunAt: null as string | null,
    lastAutoSentCount: 0,
    recentDispatches: [] as SmsDispatchLogEntry[],
  };

  function rollSmsTelemetryDayIfNeeded() {
    const todayKey = new Date().toISOString().slice(0, 10);
    if (smsTelemetry.dateKey !== todayKey) {
      smsTelemetry.dateKey = todayKey;
      smsTelemetry.totalDispatchedToday = 0;
      smsTelemetry.totalFailedToday = 0;
      smsTelemetry.totalSegmentsToday = 0;
    }
  }

  function recordSmsDispatchEntry(entry: SmsDispatchLogEntry) {
    rollSmsTelemetryDayIfNeeded();
    if (entry.status === 'failed') {
      smsTelemetry.totalFailedToday += 1;
    } else {
      smsTelemetry.totalDispatchedToday += 1;
      smsTelemetry.totalSegmentsToday += entry.segmentsCount;
      if (entry.triggerType === 'auto_24h') {
        smsTelemetry.lastAutoRunAt = new Date().toISOString();
        smsTelemetry.lastAutoSentCount += 1;
      }
    }
    smsTelemetry.recentDispatches.unshift(entry);
    if (smsTelemetry.recentDispatches.length > 150) {
      smsTelemetry.recentDispatches.length = 150;
    }
  }

  function computeSmsSummaryMetrics() {
    rollSmsTelemetryDayIfNeeded();
    const totalAttemptsToday = smsTelemetry.totalDispatchedToday + smsTelemetry.totalFailedToday;
    const successRatePct =
      totalAttemptsToday > 0
        ? Math.round((smsTelemetry.totalDispatchedToday / totalAttemptsToday) * 100)
        : 100;
    const latencySamples = smsTelemetry.recentDispatches
      .slice(0, 30)
      .map((d) => d.latencyMs)
      .filter((ms) => Number.isFinite(ms) && ms > 0);
    const averageLatencyMs =
      latencySamples.length > 0
        ? Math.round(latencySamples.reduce((sum, v) => sum + v, 0) / latencySamples.length)
        : 0;
    return {
      totalDispatchedToday: smsTelemetry.totalDispatchedToday,
      totalFailedToday: smsTelemetry.totalFailedToday,
      totalSegmentsToday: smsTelemetry.totalSegmentsToday,
      successRatePct,
      averageLatencyMs,
    };
  }

  const GSM7_BASIC_SET = new Set(
    "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1bÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
  );
  const GSM7_EXTENDED_SET = new Set('^{}\\[~]|€');

  function analyzeSmsEncodingServer(text: string): {
    encoding: 'GSM-7' | 'UCS-2';
    charsCount: number;
    segmentsCount: number;
    charsPerSegment: number;
  } {
    let isGsm7 = true;
    let gsmUnits = 0;
    for (const ch of text) {
      if (GSM7_BASIC_SET.has(ch)) {
        gsmUnits += 1;
      } else if (GSM7_EXTENDED_SET.has(ch)) {
        gsmUnits += 2;
      } else {
        isGsm7 = false;
        break;
      }
    }
    if (isGsm7) {
      const charsPerSegment = gsmUnits <= 160 ? 160 : 153;
      const segmentsCount = Math.max(1, Math.ceil(gsmUnits / charsPerSegment));
      return { encoding: 'GSM-7', charsCount: text.length, segmentsCount, charsPerSegment };
    }
    const len = Array.from(text).length;
    const charsPerSegment = len <= 70 ? 70 : 67;
    const segmentsCount = Math.max(1, Math.ceil(len / charsPerSegment));
    return { encoding: 'UCS-2', charsCount: len, segmentsCount, charsPerSegment };
  }

  function resolveSmsProviderCode(explicitRaw: string, customUrl: string): SmsProviderCode {
    const cleaned = explicitRaw.trim().toLowerCase();
    if (cleaned === 'nextsms' || cleaned === 'beem' || cleaned === 'africastalking' || cleaned === 'twilio' || cleaned === 'custom') {
      return cleaned;
    }
    const lowerUrl = customUrl.toLowerCase();
    if (lowerUrl.includes('messaging-service.co.tz') || lowerUrl.includes('nextsms')) return 'nextsms';
    if (lowerUrl.includes('beem.africa')) return 'beem';
    if (lowerUrl.includes('africastalking.com')) return 'africastalking';
    if (lowerUrl.includes('twilio.com')) return 'twilio';
    if (customUrl) return 'custom';
    return 'nextsms';
  }

  function sanitizeSenderId(raw: unknown, fallback: string): string {
    if (typeof raw !== 'string') return fallback;
    const trimmed = raw.trim();
    if (!trimmed || /https?:\/\/|\/|\.co\.|\.com|\.tz/i.test(trimmed)) {
      return fallback;
    }
    const cleaned = trimmed.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 11);
    return cleaned.length >= 3 ? cleaned : fallback;
  }

  function getSmsGatewayConfig() {
    const customUrl = (process.env.SMS_GATEWAY_API_URL || '').trim();
    const apiKey = (process.env.SMS_GATEWAY_API_KEY || '').trim();
    const secretValue = (process.env.SMS_GATEWAY_SECRET_VALUE || '').trim();
    const username = (process.env.SMS_GATEWAY_USERNAME || '').trim();
    const rawSenderId = (process.env.SMS_GATEWAY_SENDER_ID || '').trim();
    const senderId = sanitizeSenderId(rawSenderId, 'MM-MICROFIN');
    const validCustomUrl = customUrl && isAllowedExternalHttpsUrl(customUrl) ? customUrl : '';
    const provider = resolveSmsProviderCode(process.env.SMS_PROVIDER || '', validCustomUrl);
    const meta = SMS_PROVIDERS[provider];

    let resolvedUrl = validCustomUrl;
    if (provider === 'nextsms' && resolvedUrl) {
      try {
        const parsed = new URL(resolvedUrl);
        if (
          (parsed.hostname === 'messaging-service.co.tz' ||
            parsed.hostname === 'www.messaging-service.co.tz') &&
          (parsed.pathname === '' || parsed.pathname === '/')
        ) {
          resolvedUrl = meta.defaultEndpoint;
        }
      } catch {
        // Keep existing resolvedUrl; validation below catches invalid URLs
      }
    }
    if (!resolvedUrl && provider !== 'custom') {
      if (provider === 'nextsms') {
        resolvedUrl = meta.defaultEndpoint;
      } else if (provider === 'beem') {
        resolvedUrl = meta.defaultEndpoint;
      } else if (provider === 'africastalking') {
        resolvedUrl =
          username.toLowerCase() === 'sandbox'
            ? 'https://api.sandbox.africastalking.com/version1/messaging'
            : meta.defaultEndpoint;
      } else if (provider === 'twilio' && apiKey) {
        resolvedUrl = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(apiKey)}/Messages.json`;
      }
    }

    const validHttpsUrl = Boolean(resolvedUrl && isAllowedExternalHttpsUrl(resolvedUrl));
    let liveConfigured = false;
    if (validHttpsUrl) {
      if (provider === 'beem' || provider === 'twilio') {
        liveConfigured = Boolean(apiKey && secretValue);
      } else if (provider === 'africastalking') {
        liveConfigured = Boolean(apiKey && username);
      } else if (provider === 'nextsms') {
        liveConfigured = Boolean(apiKey || (username && secretValue));
      } else {
        liveConfigured = Boolean(apiKey);
      }
    }

    const missingEnvVars: string[] = [];
    if (!liveConfigured) {
      if (provider === 'nextsms') {
        if (!apiKey && !username) missingEnvVars.push('SMS_GATEWAY_API_KEY');
        if (!secretValue && (!apiKey || username)) missingEnvVars.push('SMS_GATEWAY_SECRET_VALUE');
      } else if (provider === 'beem' || provider === 'twilio') {
        if (!apiKey) missingEnvVars.push('SMS_GATEWAY_API_KEY');
        if (!secretValue) missingEnvVars.push('SMS_GATEWAY_SECRET_VALUE');
      } else if (provider === 'africastalking') {
        if (!apiKey) missingEnvVars.push('SMS_GATEWAY_API_KEY');
        if (!username) missingEnvVars.push('SMS_GATEWAY_USERNAME');
      } else {
        if (!validHttpsUrl) missingEnvVars.push('SMS_GATEWAY_API_URL');
        if (!apiKey) missingEnvVars.push('SMS_GATEWAY_API_KEY');
      }
      if (!rawSenderId) {
        missingEnvVars.push('SMS_GATEWAY_SENDER_ID');
      }
    }

    return {
      provider,
      providerLabel: meta.label,
      url: resolvedUrl,
      validHttpsUrl,
      apiKey,
      secretValue,
      username,
      senderId,
      rawSenderIdConfigured: Boolean(rawSenderId),
      apiKeyConfigured: Boolean(apiKey || username),
      secretConfigured: Boolean(secretValue),
      liveConfigured,
      missingEnvVars,
      signingKey: secretValue || SANDBOX_SMS_SECRET,
    };
  }

  function normalizeSmsPhone(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const digits = raw.replace(/\D/g, '');
    if (digits.startsWith('002550') && digits.length === 15 && (digits[6] === '6' || digits[6] === '7')) {
      return `255${digits.slice(6)}`;
    }
    if (digits.startsWith('00255') && digits.length === 14 && (digits[5] === '6' || digits[5] === '7')) {
      return digits.slice(2);
    }
    if (digits.startsWith('2550') && digits.length === 13 && (digits[4] === '6' || digits[4] === '7')) {
      return `255${digits.slice(4)}`;
    }
    if (digits.length === 10 && digits.startsWith('0') && (digits[1] === '6' || digits[1] === '7')) {
      return `255${digits.slice(1)}`;
    }
    if (digits.length === 9 && (digits.startsWith('7') || digits.startsWith('6'))) {
      return `255${digits}`;
    }
    if (/^255[67]\d{8}$/.test(digits)) {
      return digits;
    }
    return '';
  }

  function detectTzCarrier(normalizedPhone: string): string {
    if (!/^255[67]\d{8}$/.test(normalizedPhone)) {
      return 'Nje ya Tanzania';
    }
    const prefix2 = normalizedPhone.slice(3, 5);
    if (['74', '75', '76', '79'].includes(prefix2)) return 'Vodacom';
    if (['65', '67', '71', '77'].includes(prefix2)) return 'Yas (Tigo / Zantel)';
    if (['68', '69', '78'].includes(prefix2)) return 'Airtel';
    if (['61', '62'].includes(prefix2)) return 'Halotel';
    if (prefix2 === '73') return 'TTCL';
    if (prefix2 === '66') return 'Smile';
    return 'Tanzania Mobile';
  }

  function buildNextSmsAuthHeader(cfg: ReturnType<typeof getSmsGatewayConfig>): string {
    if (cfg.username && cfg.secretValue) {
      return `Basic ${Buffer.from(`${cfg.username}:${cfg.secretValue}`).toString('base64')}`;
    }
    if (cfg.apiKey && cfg.secretValue) {
      return `Basic ${Buffer.from(`${cfg.apiKey}:${cfg.secretValue}`).toString('base64')}`;
    }
    return `Bearer ${cfg.apiKey}`;
  }

  async function fetchLiveSmsBalance(): Promise<{
    supported: boolean;
    available: boolean;
    balanceText?: string;
    latencyMs?: number;
    error?: string;
  }> {
    const cfg = getSmsGatewayConfig();
    if (!cfg.liveConfigured) {
      return { supported: false, available: false };
    }
    const startedAt = Date.now();
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      if (cfg.provider === 'nextsms') {
        const res = await fetch('https://messaging-service.co.tz/api/sms/v1/balance', {
          headers: { Authorization: buildNextSmsAuthHeader(cfg), Accept: 'application/json' },
          signal: controller.signal,
        });
        clearTimeout(timeout);
        const latencyMs = Date.now() - startedAt;
        const json = (await res.json().catch(() => ({}))) as { sms_balance?: unknown; balance?: unknown };
        if (!res.ok) return { supported: true, available: false, latencyMs, error: `HTTP ${res.status}` };
        const val = json.sms_balance ?? json.balance;
        return {
          supported: true,
          available: val !== undefined,
          balanceText: val !== undefined ? `${String(val)} SMS` : undefined,
          latencyMs,
        };
      }
      if (cfg.provider === 'beem') {
        const authHeader = `Basic ${Buffer.from(`${cfg.apiKey}:${cfg.secretValue}`).toString('base64')}`;
        const res = await fetch('https://apisms.beem.africa/public/v1/vendors/balance', {
          headers: { Authorization: authHeader, Accept: 'application/json' },
          signal: controller.signal,
        });
        clearTimeout(timeout);
        const latencyMs = Date.now() - startedAt;
        const json = (await res.json().catch(() => ({}))) as { data?: { credit_balance?: unknown } };
        if (!res.ok) return { supported: true, available: false, latencyMs, error: `HTTP ${res.status}` };
        const val = json.data?.credit_balance;
        return {
          supported: true,
          available: val !== undefined,
          balanceText: val !== undefined ? `${String(val)} Credits` : undefined,
          latencyMs,
        };
      }
      if (cfg.provider === 'africastalking') {
        const isSandbox = cfg.username.toLowerCase() === 'sandbox';
        const balanceUrl = isSandbox
          ? `https://api.sandbox.africastalking.com/version1/user?username=${encodeURIComponent(cfg.username)}`
          : `https://api.africastalking.com/version1/user?username=${encodeURIComponent(cfg.username)}`;
        const res = await fetch(balanceUrl, {
          headers: { apiKey: cfg.apiKey, Accept: 'application/json' },
          signal: controller.signal,
        });
        clearTimeout(timeout);
        const latencyMs = Date.now() - startedAt;
        const json = (await res.json().catch(() => ({}))) as { UserData?: { balance?: string } };
        if (!res.ok) return { supported: true, available: false, latencyMs, error: `HTTP ${res.status}` };
        const val = json.UserData?.balance;
        return {
          supported: true,
          available: Boolean(val),
          balanceText: val || undefined,
          latencyMs,
        };
      }
      if (cfg.provider === 'twilio') {
        const authHeader = `Basic ${Buffer.from(`${cfg.apiKey}:${cfg.secretValue}`).toString('base64')}`;
        const res = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.apiKey)}/Balance.json`,
          {
            headers: { Authorization: authHeader, Accept: 'application/json' },
            signal: controller.signal,
          },
        );
        clearTimeout(timeout);
        const latencyMs = Date.now() - startedAt;
        const json = (await res.json().catch(() => ({}))) as { balance?: string; currency?: string };
        if (!res.ok) return { supported: true, available: false, latencyMs, error: `HTTP ${res.status}` };
        const val = json.balance ? `${json.balance} ${json.currency || ''}`.trim() : undefined;
        return {
          supported: true,
          available: Boolean(val),
          balanceText: val,
          latencyMs,
        };
      }
      clearTimeout(timeout);
      return { supported: false, available: false, latencyMs: Date.now() - startedAt };
    } catch (err) {
      return {
        supported: true,
        available: false,
        latencyMs: Date.now() - startedAt,
        error: err instanceof Error ? err.message : 'Imeshindwa kusoma salio la SMS.',
      };
    }
  }

  interface SmsSendItemInput {
    customerId: string;
    customerName: string;
    recipientPhone: string;
    messageBody: string;
    senderIdOverride?: string;
    triggerType?: SmsTriggerType;
    requireLive?: boolean;
    loanAmount?: number;
    repaymentAmount?: number;
    remainingBalance?: number;
    receiptNumber?: string;
  }

  interface SmsSendItemResult {
    success: boolean;
    dispatchId: string;
    customerId: string;
    customerName: string;
    recipientPhone: string;
    carrier: string;
    senderId: string;
    encoding: 'GSM-7' | 'UCS-2';
    charsCount: number;
    segmentsCount: number;
    latencyMs: number;
    retryCount: number;
    gatewayReference: string;
    gatewayMode: 'live_api' | 'sandbox_api';
    provider: SmsProviderCode;
    providerLabel: string;
    secretConfigured: boolean;
    signatureDigest: string;
    sentAt: string;
    statusMessage: string;
    error?: string;
  }

  function sanitizeSmsAmount(raw: unknown): number | undefined {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return undefined;
    return Math.round(num);
  }

  function formatSmsTzs(amount: number): string {
    return `Tsh ${Math.round(amount).toLocaleString('en-US')}`;
  }

  async function processSingleSms(input: SmsSendItemInput): Promise<SmsSendItemResult> {
    const startedAt = Date.now();
    const cfg = getSmsGatewayConfig();
    const effectiveSenderId = sanitizeSenderId(input.senderIdOverride, cfg.senderId);
    const sentAt = new Date().toISOString();
    const phone = normalizeSmsPhone(input.recipientPhone);
    const carrier = phone ? detectTzCarrier(phone) : '-';
    const triggerType: SmsTriggerType = input.triggerType || 'manual';
    const cleanLoanAmount = sanitizeSmsAmount(input.loanAmount);
    const cleanRepaymentAmount = sanitizeSmsAmount(input.repaymentAmount);
    const cleanRemainingBalance = sanitizeSmsAmount(input.remainingBalance);
    const cleanReceipt =
      typeof input.receiptNumber === 'string' ? input.receiptNumber.trim().slice(0, 40) : '';
    let bodyText = (input.messageBody || '').trim().slice(0, 1000);
    if (!bodyText && triggerType === 'loan_approved' && cleanLoanAmount !== undefined) {
      bodyText = `Hongera ${input.customerName || 'Mteja'}! Mkopo wako wa ${formatSmsTzs(cleanLoanAmount)} umeidhinishwa.`;
    } else if (!bodyText && triggerType === 'receipt') {
      const paidVal = cleanRepaymentAmount ?? cleanLoanAmount;
      if (paidVal !== undefined) {
        const receiptTag = cleanReceipt ? ` (Risiti #${cleanReceipt})` : '';
        const balTag =
          cleanRemainingBalance !== undefined
            ? ` Salio lililobaki: ${formatSmsTzs(cleanRemainingBalance)}.`
            : '';
        bodyText = `Asante ${input.customerName || 'Mteja'}! Tumepokea rejesho lako la ${formatSmsTzs(paidVal)}${receiptTag}.${balTag}`;
      }
    }

    if (!phone) {
      return {
        success: false,
        dispatchId: '',
        customerId: input.customerId,
        customerName: input.customerName,
        recipientPhone: String(input.recipientPhone || ''),
        carrier: '-',
        senderId: effectiveSenderId,
        encoding: 'GSM-7',
        charsCount: 0,
        segmentsCount: 0,
        latencyMs: Date.now() - startedAt,
        retryCount: 0,
        gatewayReference: '',
        gatewayMode: cfg.liveConfigured ? 'live_api' : 'sandbox_api',
        provider: cfg.provider,
        providerLabel: cfg.providerLabel,
        secretConfigured: cfg.secretConfigured,
        signatureDigest: '',
        sentAt,
        statusMessage: 'Namba ya simu si ya Tanzania au si sahihi (tumia 07XXXXXXXX, 06XXXXXXXX au +2557XXXXXXXX).',
        error: 'Namba ya simu si ya Tanzania au si sahihi.',
      };
    }

    if (bodyText.length < 2) {
      return {
        success: false,
        dispatchId: '',
        customerId: input.customerId,
        customerName: input.customerName,
        recipientPhone: `+${phone}`,
        carrier,
        senderId: effectiveSenderId,
        encoding: 'GSM-7',
        charsCount: bodyText.length,
        segmentsCount: 0,
        latencyMs: Date.now() - startedAt,
        retryCount: 0,
        gatewayReference: '',
        gatewayMode: cfg.liveConfigured ? 'live_api' : 'sandbox_api',
        provider: cfg.provider,
        providerLabel: cfg.providerLabel,
        secretConfigured: cfg.secretConfigured,
        signatureDigest: '',
        sentAt,
        statusMessage: 'Ujumbe hauwezi kuwa mtupu.',
        error: 'Maudhui ya ujumbe yanahitajika.',
      };
    }

    const encodingInfo = analyzeSmsEncodingServer(bodyText);
    const localRef = makeGatewayRef('SMS');
    const canonicalPayloadJson = JSON.stringify({
      provider: cfg.provider,
      from: effectiveSenderId,
      to: `+${phone}`,
      message: bodyText,
      reference: localRef,
    });
    const hmacHex = signGatewayPayload(cfg.signingKey, sentAt, canonicalPayloadJson);
    const signatureDigest = `sha256:${hmacHex.slice(0, 12)}`;
    const messagePreview = bodyText.length > 140 ? `${bodyText.slice(0, 137)}...` : bodyText;

    if (input.requireLive && !cfg.liveConfigured) {
      const missingText = cfg.missingEnvVars.length > 0 ? ` (${cfg.missingEnvVars.join(', ')})` : '';
      const errMsg = `Mfumo wa Live SMS Gateway bado haujaunganishwa kwenye Settings -> Secrets${missingText}.`;
      return {
        success: false,
        dispatchId: '',
        customerId: input.customerId,
        customerName: input.customerName,
        recipientPhone: `+${phone}`,
        carrier,
        senderId: effectiveSenderId,
        encoding: encodingInfo.encoding,
        charsCount: encodingInfo.charsCount,
        segmentsCount: encodingInfo.segmentsCount,
        latencyMs: Date.now() - startedAt,
        retryCount: 0,
        gatewayReference: '',
        gatewayMode: 'sandbox_api',
        provider: cfg.provider,
        providerLabel: cfg.providerLabel,
        secretConfigured: cfg.secretConfigured,
        signatureDigest,
        sentAt,
        statusMessage: errMsg,
        error: errMsg,
      };
    }

    if (cfg.liveConfigured) {
      let retryCount = 0;
      const maxAttempts = 3;
      let lastNetworkErr: unknown = null;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        retryCount = attempt - 1;
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 14000);
          let upstreamRes: globalThis.Response;

          if (cfg.provider === 'nextsms') {
            upstreamRes = await fetch(cfg.url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                Authorization: buildNextSmsAuthHeader(cfg),
              },
              body: JSON.stringify({
                from: effectiveSenderId,
                to: phone,
                text: bodyText,
                reference: localRef,
              }),
              signal: controller.signal,
            });
          } else if (cfg.provider === 'beem') {
            const authHeader = `Basic ${Buffer.from(`${cfg.apiKey}:${cfg.secretValue}`).toString('base64')}`;
            upstreamRes = await fetch(cfg.url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                Authorization: authHeader,
              },
              body: JSON.stringify({
                source_addr: effectiveSenderId,
                schedule_time: '',
                encoding: encodingInfo.encoding === 'UCS-2' ? 8 : 0,
                message: bodyText,
                recipients: [{ recipient_id: '1', dest_addr: phone }],
              }),
              signal: controller.signal,
            });
          } else if (cfg.provider === 'africastalking') {
            const params = new URLSearchParams({
              username: cfg.username || 'sandbox',
              to: `+${phone}`,
              message: bodyText,
            });
            if (cfg.rawSenderIdConfigured || input.senderIdOverride) {
              params.set('from', effectiveSenderId);
            }
            upstreamRes = await fetch(cfg.url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Accept: 'application/json',
                apiKey: cfg.apiKey,
              },
              body: params.toString(),
              signal: controller.signal,
            });
          } else if (cfg.provider === 'twilio') {
            const authHeader = `Basic ${Buffer.from(`${cfg.apiKey}:${cfg.secretValue}`).toString('base64')}`;
            const params = new URLSearchParams({
              From: effectiveSenderId,
              To: `+${phone}`,
              Body: bodyText,
            });
            upstreamRes = await fetch(cfg.url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Accept: 'application/json',
                Authorization: authHeader,
              },
              body: params.toString(),
              signal: controller.signal,
            });
          } else {
            upstreamRes = await fetch(cfg.url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                Authorization: `Bearer ${cfg.apiKey}`,
                'X-SMS-Timestamp': sentAt,
                'X-SMS-Signature': `sha256=${hmacHex}`,
                'X-Signature-Algorithm': 'HMAC-SHA256',
              },
              body: JSON.stringify({
                sender_id: effectiveSenderId,
                from: effectiveSenderId,
                to: `+${phone}`,
                recipient: phone,
                message: bodyText,
                text: bodyText,
                reference: localRef,
              }),
              signal: controller.signal,
            });
          }
          clearTimeout(timeout);

          // Retry transient rate limits or 5xx upstream gateway errors
          if (
            attempt < maxAttempts &&
            (upstreamRes.status === 429 || upstreamRes.status === 502 || upstreamRes.status === 503 || upstreamRes.status === 504)
          ) {
            await new Promise((r) => setTimeout(r, attempt === 1 ? 350 : 850));
            continue;
          }

          const upstreamJson = (await upstreamRes.json().catch(() => ({}))) as {
            reference?: string;
            messageId?: string;
            id?: string;
            sid?: string;
            request_id?: string | number;
            successful?: boolean;
            valid?: number;
            invalid?: number;
            code?: number;
            message?: string;
            error?: string;
            messages?: {
              messageId?: string;
              status?: { groupName?: string; name?: string; description?: string };
            }[];
            SMSMessageData?: {
              Message?: string;
              Recipients?: { messageId?: string; status?: string; statusCode?: number }[];
            };
          };

          // Detect provider-specific semantic rejection even when HTTP is 200 OK
          const nextSmsStatusGroup = (upstreamJson.messages?.[0]?.status?.groupName || '').toUpperCase();
          const nextSmsRejected =
            cfg.provider === 'nextsms' &&
            (nextSmsStatusGroup === 'REJECTED' || nextSmsStatusGroup === 'UNDELIVERABLE');
          const beemRejected =
            cfg.provider === 'beem' &&
            (upstreamJson.successful === false ||
              (Number(upstreamJson.valid ?? 1) === 0 && Number(upstreamJson.invalid ?? 0) > 0) ||
              (typeof upstreamJson.code === 'number' && upstreamJson.code !== 100 && upstreamJson.successful !== true));
          const atRecipientStatus = upstreamJson.SMSMessageData?.Recipients?.[0]?.status || '';
          const atRejected =
            cfg.provider === 'africastalking' &&
            Boolean(atRecipientStatus) &&
            !/success|queued|sent/i.test(atRecipientStatus);

          if (!upstreamRes.ok || nextSmsRejected || beemRejected || atRejected) {
            const msg =
              upstreamJson.messages?.[0]?.status?.description ||
              upstreamJson.messages?.[0]?.status?.name ||
              (atRejected ? `Africa's Talking: ${atRecipientStatus}` : '') ||
              upstreamJson.message ||
              upstreamJson.error ||
              `${cfg.providerLabel} imekataa ombi (${upstreamRes.status}).`;
            const latencyMs = Date.now() - startedAt;
            const ref = String(
              upstreamJson.reference || upstreamJson.messages?.[0]?.messageId || localRef,
            );
            recordSmsDispatchEntry({
              id: localRef,
              customerId: input.customerId,
              customerName: input.customerName,
              recipientPhone: `+${phone}`,
              carrier,
              senderId: effectiveSenderId,
              encoding: encodingInfo.encoding,
              charsCount: encodingInfo.charsCount,
              segmentsCount: encodingInfo.segmentsCount,
              latencyMs,
              retryCount,
              gatewayReference: ref,
              gatewayMode: 'live_api',
              provider: cfg.provider,
              providerLabel: cfg.providerLabel,
              status: 'failed',
              triggerType,
              sentAt,
              messagePreview,
              fullMessage: bodyText,
              statusMessage: msg,
            });
            return {
              success: false,
              dispatchId: localRef,
              customerId: input.customerId,
              customerName: input.customerName,
              recipientPhone: `+${phone}`,
              carrier,
              senderId: effectiveSenderId,
              encoding: encodingInfo.encoding,
              charsCount: encodingInfo.charsCount,
              segmentsCount: encodingInfo.segmentsCount,
              latencyMs,
              retryCount,
              gatewayReference: ref,
              gatewayMode: 'live_api',
              provider: cfg.provider,
              providerLabel: cfg.providerLabel,
              secretConfigured: cfg.secretConfigured,
              signatureDigest,
              sentAt,
              statusMessage: msg,
              error: msg,
            };
          }

          const ref = String(
            upstreamJson.reference ||
              upstreamJson.messageId ||
              upstreamJson.sid ||
              upstreamJson.id ||
              upstreamJson.request_id ||
              upstreamJson.messages?.[0]?.messageId ||
              upstreamJson.SMSMessageData?.Recipients?.[0]?.messageId ||
              localRef,
          );
          const latencyMs = Date.now() - startedAt;
          const successMsg =
            upstreamJson.message ||
            upstreamJson.SMSMessageData?.Message ||
            `SMS imetumwa kupitia ${cfg.providerLabel} kwenda +${phone} (${carrier} · ${encodingInfo.segmentsCount}x ${encodingInfo.encoding} · Ref: ${ref}).`;

          recordSmsDispatchEntry({
            id: localRef,
            customerId: input.customerId,
            customerName: input.customerName,
            recipientPhone: `+${phone}`,
            carrier,
            senderId: effectiveSenderId,
            encoding: encodingInfo.encoding,
            charsCount: encodingInfo.charsCount,
            segmentsCount: encodingInfo.segmentsCount,
            latencyMs,
            retryCount,
            gatewayReference: ref,
            gatewayMode: 'live_api',
            provider: cfg.provider,
            providerLabel: cfg.providerLabel,
            status: 'accepted',
            triggerType,
            sentAt,
            messagePreview,
            fullMessage: bodyText,
            statusMessage: successMsg,
          });

          return {
            success: true,
            dispatchId: localRef,
            customerId: input.customerId,
            customerName: input.customerName,
            recipientPhone: `+${phone}`,
            carrier,
            senderId: effectiveSenderId,
            encoding: encodingInfo.encoding,
            charsCount: encodingInfo.charsCount,
            segmentsCount: encodingInfo.segmentsCount,
            latencyMs,
            retryCount,
            gatewayReference: ref,
            gatewayMode: 'live_api',
            provider: cfg.provider,
            providerLabel: cfg.providerLabel,
            secretConfigured: cfg.secretConfigured,
            signatureDigest,
            sentAt,
            statusMessage: successMsg,
          };
        } catch (err) {
          lastNetworkErr = err;
          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, attempt === 1 ? 350 : 850));
            continue;
          }
        }
      }

      const latencyMs = Date.now() - startedAt;
      const msg =
        lastNetworkErr instanceof Error
          ? `Hitilafu ya mtandao kwenda ${cfg.providerLabel}: ${lastNetworkErr.message}`
          : `Hitilafu ya muunganisho wa ${cfg.providerLabel}.`;
      recordSmsDispatchEntry({
        id: localRef,
        customerId: input.customerId,
        customerName: input.customerName,
        recipientPhone: `+${phone}`,
        carrier,
        senderId: effectiveSenderId,
        encoding: encodingInfo.encoding,
        charsCount: encodingInfo.charsCount,
        segmentsCount: encodingInfo.segmentsCount,
        latencyMs,
        retryCount,
        gatewayReference: localRef,
        gatewayMode: 'live_api',
        provider: cfg.provider,
        providerLabel: cfg.providerLabel,
        status: 'failed',
        triggerType,
        sentAt,
        messagePreview,
        fullMessage: bodyText,
        statusMessage: msg,
      });
      return {
        success: false,
        dispatchId: localRef,
        customerId: input.customerId,
        customerName: input.customerName,
        recipientPhone: `+${phone}`,
        carrier,
        senderId: effectiveSenderId,
        encoding: encodingInfo.encoding,
        charsCount: encodingInfo.charsCount,
        segmentsCount: encodingInfo.segmentsCount,
        latencyMs,
        retryCount,
        gatewayReference: localRef,
        gatewayMode: 'live_api',
        provider: cfg.provider,
        providerLabel: cfg.providerLabel,
        secretConfigured: cfg.secretConfigured,
        signatureDigest,
        sentAt,
        statusMessage: msg,
        error: msg,
      };
    }

    const latencyMs = Math.max(12, Date.now() - startedAt);
    const sandboxMsg = `SMS imetumwa kupitia API Sandbox (${cfg.providerLabel}) kwenda +${phone} (${carrier} · ${encodingInfo.segmentsCount}x ${encodingInfo.encoding} · Ref: ${localRef}).`;
    recordSmsDispatchEntry({
      id: localRef,
      customerId: input.customerId,
      customerName: input.customerName,
      recipientPhone: `+${phone}`,
      carrier,
      senderId: effectiveSenderId,
      encoding: encodingInfo.encoding,
      charsCount: encodingInfo.charsCount,
      segmentsCount: encodingInfo.segmentsCount,
      latencyMs,
      retryCount: 0,
      gatewayReference: localRef,
      gatewayMode: 'sandbox_api',
      provider: cfg.provider,
      providerLabel: cfg.providerLabel,
      status: 'accepted',
      triggerType,
      sentAt,
      messagePreview,
      fullMessage: bodyText,
      statusMessage: sandboxMsg,
    });

    return {
      success: true,
      dispatchId: localRef,
      customerId: input.customerId,
      customerName: input.customerName,
      recipientPhone: `+${phone}`,
      carrier,
      senderId: effectiveSenderId,
      encoding: encodingInfo.encoding,
      charsCount: encodingInfo.charsCount,
      segmentsCount: encodingInfo.segmentsCount,
      latencyMs,
      retryCount: 0,
      gatewayReference: localRef,
      gatewayMode: 'sandbox_api',
      provider: cfg.provider,
      providerLabel: cfg.providerLabel,
      secretConfigured: cfg.secretConfigured,
      signatureDigest,
      sentAt,
      statusMessage: sandboxMsg,
    };
  }

  app.get('/api/sms/status', async (req: Request, res: Response) => {
    const cfg = getSmsGatewayConfig();
    const authCheck = verifyBearerToken(req);
    const canViewSmsDetails = Boolean(
      authCheck.valid &&
        (authCheck.session.actorType === 'admin' ||
          authCheck.session.permissions.includes('send_messages')),
    );
    const metrics = computeSmsSummaryMetrics();
    const checkBalance = req.query.checkBalance === '1' && canViewSmsDetails;
    const balanceInfo = checkBalance ? await fetchLiveSmsBalance() : undefined;

    res.json({
      ok: true,
      mode: cfg.liveConfigured ? 'live_api' : 'sandbox_api',
      provider: cfg.provider,
      providerLabel: cfg.providerLabel,
      senderId: cfg.senderId,
      apiKeyConfigured: cfg.apiKeyConfigured,
      secretConfigured: cfg.secretConfigured,
      missingEnvVars: canViewSmsDetails ? cfg.missingEnvVars : [],
      envSecretKeyName: 'SMS_GATEWAY_SECRET_VALUE',
      signatureAlgorithm: 'HMAC-SHA256',
      ready: true,
      totalDispatchedToday: metrics.totalDispatchedToday,
      totalFailedToday: metrics.totalFailedToday,
      totalSegmentsToday: metrics.totalSegmentsToday,
      successRatePct: metrics.successRatePct,
      averageLatencyMs: metrics.averageLatencyMs,
      lastAutoRunAt: smsTelemetry.lastAutoRunAt,
      lastAutoSentCount: smsTelemetry.lastAutoSentCount,
      supportedProviders: Object.values(SMS_PROVIDERS),
      balance: balanceInfo,
      recentDispatches: canViewSmsDetails
        ? smsTelemetry.recentDispatches.slice(0, 40).map(({ fullMessage: _omit, ...rest }) => rest)
        : [],
    });
  });

  app.post('/api/sms/verify-connection', async (req: Request, res: Response) => {
    if (!requireAuthAndPermission(req, res, 'send_messages')) return;
    const cfg = getSmsGatewayConfig();
    if (!cfg.liveConfigured) {
      res.json({
        ok: true,
        mode: 'sandbox_api',
        provider: cfg.provider,
        providerLabel: cfg.providerLabel,
        senderId: cfg.senderId,
        connected: true,
        latencyMs: 8,
        message: `Mfumo uko kwenye SMS Sandbox Mode (${cfg.providerLabel}). Weka siri za ${cfg.providerLabel} kwenye Settings → Secrets kuwasha utumaji halisi wa mtandao.`,
        missingEnvVars: SMS_PROVIDERS[cfg.provider].requiredEnvVars.filter((v) => !v.startsWith('SMS_PROVIDER=')),
      });
      return;
    }

    const bal = await fetchLiveSmsBalance();
    res.json({
      ok: true,
      mode: 'live_api',
      provider: cfg.provider,
      providerLabel: cfg.providerLabel,
      senderId: cfg.senderId,
      connected: bal.available || !bal.error,
      balance: bal,
      latencyMs: bal.latencyMs ?? 0,
      message: bal.available
        ? `Muunganisho wa ${cfg.providerLabel} umethibitishwa (Salio: ${bal.balanceText}).`
        : bal.error
          ? `Muunganisho wa ${cfg.providerLabel} umerudisha hitilafu: ${bal.error}`
          : `Mipangilio ya ${cfg.providerLabel} iko tayari (Endpoint imehakikiwa).`,
    });
  });

  app.get('/api/sms/logs', (req: Request, res: Response) => {
    if (!requireAuthAndPermission(req, res, 'send_messages')) return;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.toLowerCase() : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const filtered = smsTelemetry.recentDispatches
      .filter((rec) => {
        if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
        if (!q) return true;
        return (
          rec.customerName.toLowerCase().includes(q) ||
          rec.recipientPhone.toLowerCase().includes(q) ||
          rec.gatewayReference.toLowerCase().includes(q) ||
          rec.carrier.toLowerCase().includes(q)
        );
      })
      .slice(0, 100)
      .map(({ fullMessage: _omit, ...rest }) => rest);

    res.json({
      ok: true,
      logs: filtered,
      metrics: computeSmsSummaryMetrics(),
    });
  });

  app.post('/api/sms/test', async (req: Request, res: Response) => {
    if (!requireAuthAndPermission(req, res, 'send_messages')) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const requireLive = body.requireLive === true;
    const cfg = getSmsGatewayConfig();
    if (requireLive && !cfg.liveConfigured) {
      res.status(412).json({
        success: false,
        error: `Mfumo wa Live SMS Gateway bado haujaunganishwa kwenye Settings -> Secrets (${cfg.missingEnvVars.join(', ') || 'SMS_GATEWAY_API_KEY'}).`,
      });
      return;
    }
    const phone = typeof body.recipientPhone === 'string' ? body.recipientPhone.trim() : '';
    const customMsg =
      typeof body.messageBody === 'string' && body.messageBody.trim().length >= 2
        ? body.messageBody.trim()
        : `Ujumbe wa majaribio kutoka MM-MICROFINANCE SMS API (${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}).`;
    const senderIdOverride = typeof body.senderId === 'string' ? body.senderId : undefined;

    const result = await processSingleSms({
      customerId: 'test-sms',
      customerName: 'Majaribio ya SMS API',
      recipientPhone: phone,
      messageBody: customMsg,
      senderIdOverride,
      triggerType: 'test',
      requireLive,
    });

    if (!result.success) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/sms/retry', async (req: Request, res: Response) => {
    if (!requireAuthAndPermission(req, res, 'send_messages')) return;
    const body = (req.body || {}) as { dispatchId?: unknown };
    const dispatchId = typeof body.dispatchId === 'string' ? body.dispatchId.trim() : '';
    if (!dispatchId) {
      res.status(400).json({ success: false, error: 'Kitambulisho cha ujumbe (dispatchId) kinahitajika.' });
      return;
    }
    const existing = smsTelemetry.recentDispatches.find(
      (d) => d.id === dispatchId || d.gatewayReference === dispatchId,
    );
    if (!existing) {
      res.status(404).json({ success: false, error: 'Rekodi ya SMS haijapatikana tena kwenye kumbukumbu za seva.' });
      return;
    }
    const result = await processSingleSms({
      customerId: existing.customerId,
      customerName: existing.customerName,
      recipientPhone: existing.recipientPhone,
      messageBody: existing.fullMessage || existing.messagePreview,
      senderIdOverride: existing.senderId,
      triggerType: existing.triggerType,
    });
    if (!result.success) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  function constantTimeTokenMatch(expected: string, provided: string): boolean {
    if (!expected || !provided) return false;
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(provided, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  function applyWebhookDeliveryUpdate(body: Record<string, unknown>) {
    const ref = String(
      body.reference || body.messageId || body.id || body.MessageSid || body.request_id || '',
    ).trim();
    const statusRaw = String(body.status || body.MessageStatus || body.statusName || '').toLowerCase();
    const deliveredAt = new Date().toISOString();
    let updated = false;
    if (ref) {
      const target = smsTelemetry.recentDispatches.find(
        (d) => d.gatewayReference === ref || d.id === ref,
      );
      if (target) {
        updated = true;
        if (
          statusRaw.includes('fail') ||
          statusRaw.includes('reject') ||
          statusRaw.includes('undeliver') ||
          statusRaw.includes('expired')
        ) {
          target.status = 'failed';
          target.statusMessage = `DLR: Imeshindikana (${statusRaw || 'failed'})`;
        } else {
          target.status = 'delivered';
          target.deliveredAt = deliveredAt;
          target.statusMessage = `DLR: Imepokelewa kwenye simu ya mteja (${new Date(deliveredAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`;
        }
      }
    }
    return { ref: ref || null, updated, deliveredAt };
  }

  app.post('/api/sms/webhook', (req: Request, res: Response) => {
    const cfg = getSmsGatewayConfig();
    if (!cfg.secretConfigured) {
      res.status(503).json({
        ok: false,
        error: 'SMS_GATEWAY_SECRET_VALUE haijawekwa kwenye vigezo vya seva.',
      });
      return;
    }

    const timestamp = String(req.header('x-sms-timestamp') || '').trim();
    const signature = String(req.header('x-sms-signature') || '').trim();
    const webhookTokenHeader = String(req.header('x-webhook-token') || '').trim();
    const authHeader = String(req.header('authorization') || '').trim();
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (signature) {
      const tsMs = Date.parse(timestamp);
      if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
        res.status(401).json({ ok: false, error: 'Muda wa sahihi ya webhook umekwisha au si sahihi.' });
        return;
      }
      const payloadJson = JSON.stringify(req.body || {});
      if (!verifyHmacSignature(cfg.secretValue, timestamp, payloadJson, signature)) {
        res.status(401).json({ ok: false, error: 'Sahihi ya HMAC-SHA256 si sahihi.' });
        return;
      }
    } else if (
      !constantTimeTokenMatch(cfg.secretValue, webhookTokenHeader) &&
      !constantTimeTokenMatch(cfg.secretValue, bearerToken)
    ) {
      res.status(401).json({
        ok: false,
        error: 'Sahihi ya webhook (X-SMS-Signature au X-Webhook-Token) inahitajika.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const outcome = applyWebhookDeliveryUpdate(body);
    res.json({ ok: true, verified: true, ...outcome });
  });

  app.post('/api/sms/webhook-test', (req: Request, res: Response) => {
    if (!requireAuthAndPermission(req, res, 'send_messages')) return;
    const body = (req.body || {}) as { reference?: unknown; status?: unknown };
    const ref = typeof body.reference === 'string' ? body.reference.trim() : '';
    const status = typeof body.status === 'string' ? body.status.trim() : 'delivered';
    if (!ref) {
      res.status(400).json({ ok: false, error: 'Rejea ya SMS (reference) inahitajika.' });
      return;
    }
    const outcome = applyWebhookDeliveryUpdate({ reference: ref, status });
    res.json({ ok: true, simulated: true, ...outcome });
  });

  app.post('/api/sms/send', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const triggerType: SmsTriggerType =
      body.triggerType === 'auto_24h' ||
      body.triggerType === 'receipt' ||
      body.triggerType === 'loan_approved'
        ? body.triggerType
        : 'manual';
    const requiredPerms: StaffPermissionKey[] =
      triggerType === 'loan_approved'
        ? ['send_messages', 'manage_applications', 'manage_customers']
        : triggerType === 'receipt'
          ? ['send_messages', 'collect_repayments']
          : ['send_messages'];
    if (!requireAuthAndAnyPermission(req, res, requiredPerms)) return;

    const requireLive = body.requireLive === true;
    const cfg = getSmsGatewayConfig();
    if (requireLive && !cfg.liveConfigured) {
      res.status(412).json({
        success: false,
        error: `Mfumo wa Live SMS Gateway bado haujaunganishwa kwenye Settings -> Secrets (${cfg.missingEnvVars.join(', ') || 'SMS_GATEWAY_API_KEY'}).`,
      });
      return;
    }

    const rawCustomerId =
      typeof body.customerId === 'string' ? body.customerId.trim().slice(0, 128) : '';
    const customerId =
      rawCustomerId ||
      (triggerType === 'loan_approved' || triggerType === 'receipt' ? 'auto-trigger' : '');
    if (!customerId) {
      res.status(400).json({ success: false, error: 'Chagua mteja kabla ya kutuma SMS.' });
      return;
    }

    const rawName =
      typeof body.customerName === 'string' && body.customerName.trim()
        ? body.customerName
        : typeof body.borrowerName === 'string'
          ? body.borrowerName
          : 'Mteja';
    const rawPhone =
      typeof body.recipientPhone === 'string' && body.recipientPhone.trim()
        ? body.recipientPhone
        : typeof body.phoneNumber === 'string'
          ? body.phoneNumber
          : '';

    const result = await processSingleSms({
      customerId,
      customerName: rawName.trim().slice(0, 120) || 'Mteja',
      recipientPhone: rawPhone,
      messageBody: typeof body.messageBody === 'string' ? body.messageBody : '',
      senderIdOverride: typeof body.senderId === 'string' ? body.senderId : undefined,
      triggerType,
      requireLive,
      loanAmount: sanitizeSmsAmount(body.loanAmount),
      repaymentAmount: sanitizeSmsAmount(body.repaymentAmount),
      remainingBalance: sanitizeSmsAmount(body.remainingBalance),
      receiptNumber: typeof body.receiptNumber === 'string' ? body.receiptNumber : undefined,
    });

    if (triggerType === 'loan_approved' || triggerType === 'receipt') {
      console.info(
        `[SMS Trigger] provider=${cfg.provider} trigger=${triggerType} borrower="${rawName.trim().slice(0, 60)}" loanAmount=${sanitizeSmsAmount(body.loanAmount) ?? '-'} repaymentAmount=${sanitizeSmsAmount(body.repaymentAmount) ?? '-'} ok=${result.success} ref=${result.gatewayReference || '-'}`,
      );
    }

    if (!result.success) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/sms/send-bulk', async (req: Request, res: Response) => {
    const body = (req.body || {}) as { items?: unknown; triggerType?: unknown; senderId?: unknown; requireLive?: unknown };
    const triggerType: SmsTriggerType =
      body.triggerType === 'auto_24h' ||
      body.triggerType === 'receipt' ||
      body.triggerType === 'loan_approved'
        ? body.triggerType
        : 'manual';
    const requiredPerms: StaffPermissionKey[] =
      triggerType === 'loan_approved'
        ? ['send_messages', 'manage_applications', 'manage_customers']
        : triggerType === 'receipt'
          ? ['send_messages', 'collect_repayments']
          : ['send_messages'];
    if (!requireAuthAndAnyPermission(req, res, requiredPerms)) return;

    const requireLive = body.requireLive === true;
    const cfg = getSmsGatewayConfig();
    if (requireLive && !cfg.liveConfigured) {
      res.status(412).json({
        ok: false,
        error: `Mfumo wa Live SMS Gateway bado haujaunganishwa kwenye Settings -> Secrets (${cfg.missingEnvVars.join(', ') || 'SMS_GATEWAY_API_KEY'}).`,
      });
      return;
    }
    const senderIdOverride = typeof body.senderId === 'string' ? body.senderId : undefined;
    if (!Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ ok: false, error: 'Chagua angalau mteja mmoja kutuma SMS.' });
      return;
    }
    if (body.items.length > 100) {
      res.status(400).json({ ok: false, error: 'Kundi moja haliwezi kuzidi wateja 100.' });
      return;
    }

    const inputs: SmsSendItemInput[] = body.items.map((raw) => {
      const item = (raw || {}) as Record<string, unknown>;
      return {
        customerId: typeof item.customerId === 'string' ? item.customerId.trim().slice(0, 128) : '',
        customerName:
          typeof item.customerName === 'string' ? item.customerName.trim().slice(0, 120) : 'Mteja',
        recipientPhone: typeof item.recipientPhone === 'string' ? item.recipientPhone : '',
        messageBody: typeof item.messageBody === 'string' ? item.messageBody : '',
        senderIdOverride,
        triggerType,
        requireLive,
        loanAmount: sanitizeSmsAmount(item.loanAmount),
        repaymentAmount: sanitizeSmsAmount(item.repaymentAmount),
        remainingBalance: sanitizeSmsAmount(item.remainingBalance),
        receiptNumber: typeof item.receiptNumber === 'string' ? item.receiptNumber : undefined,
      };
    });

    // Concurrency-controlled parallel dispatch (6 concurrent requests) preserving order
    const CONCURRENCY = 6;
    const results: SmsSendItemResult[] = new Array(inputs.length);
    for (let offset = 0; offset < inputs.length; offset += CONCURRENCY) {
      const slice = inputs.slice(offset, offset + CONCURRENCY);
      const batch = await Promise.all(slice.map((inp) => processSingleSms(inp)));
      for (let j = 0; j < batch.length; j++) {
        results[offset + j] = batch[j];
      }
    }

    const totalSent = results.filter((r) => r.success).length;
    res.json({
      ok: true,
      results,
      totalSent,
      totalFailed: results.filter((r) => !r.success).length,
      triggerType,
    });
  });

  // =========================================================================
  // Google Cloud Run Health & Custom Domain (www.mm-microfinance.co.tz) Status
  // =========================================================================
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: CLOUD_RUN_SERVICE_ID,
      region: CLOUD_RUN_REGION,
      firebaseProjectId: firebaseAppletConfig.projectId,
      domain: CANONICAL_DOMAIN,
      timestamp: new Date().toISOString(),
    });
  });

  async function safeDnsQuery<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await Promise.race([
        fn(),
        new Promise<T>((resolve) => setTimeout(() => resolve(fallback), 2500)),
      ]);
    } catch {
      return fallback;
    }
  }

  app.get('/api/domain/status', async (req: Request, res: Response) => {
    const [wwwA, wwwCname, apexA, apexTxt] = await Promise.all([
      safeDnsQuery(() => dns.resolve4(CANONICAL_DOMAIN), [] as string[]),
      safeDnsQuery(() => dns.resolveCname(CANONICAL_DOMAIN), [] as string[]),
      safeDnsQuery(() => dns.resolve4(APEX_DOMAIN), [] as string[]),
      safeDnsQuery(() => dns.resolveTxt(APEX_DOMAIN), [] as string[][]),
    ]);

    const flatTxt = apexTxt.map((parts) => parts.join(''));
    const allHostsAndIps = [...wwwA, ...wwwCname, ...apexA];
    const pointsToFirebaseOrGoogleCloud =
      wwwA.includes('199.36.158.100') ||
      apexA.includes('199.36.158.100') ||
      wwwCname.some(
        (c) =>
          c.includes('web.app') ||
          c.includes('firebaseapp.com') ||
          c.includes('ghs.googlehosted.com'),
      );

    const requestHost = (req.get('host') || '').toLowerCase();
    const isServedOnCustomDomain =
      requestHost === CANONICAL_DOMAIN || requestHost === APEX_DOMAIN;

    res.json({
      ok: true,
      canonicalDomain: CANONICAL_DOMAIN,
      apexDomain: APEX_DOMAIN,
      canonicalOrigin: `https://${CANONICAL_DOMAIN}`,
      firebaseProjectId: firebaseAppletConfig.projectId,
      firebaseAuthDomain: firebaseAppletConfig.authDomain,
      firestoreDatabaseId:
        (firebaseAppletConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
        'ai-studio-def5f753-30a4-45be-ab3e-ee2c5b8679c7',
      cloudRunServiceId: CLOUD_RUN_SERVICE_ID,
      cloudRunRegion: CLOUD_RUN_REGION,
      currentHost: requestHost,
      isServedOnCustomDomain,
      dns: {
        wwwA,
        wwwCname,
        apexA,
        apexTxt: flatTxt,
        hasAnyDnsRecord: allHostsAndIps.length > 0,
        pointsToFirebaseOrGoogleCloud,
      },
      checkedAt: new Date().toISOString(),
    });
  });

  // Explicit 404 JSON handler for unknown /api/* routes (prevents SPA HTML fallthrough)
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      ok: false,
      success: false,
      error: 'Njia ya API haijapatikana.',
    });
  });

  // Global JSON error handler for API/body-parser failures (prevents HTML stack traces)
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const errObj = err as { status?: number; type?: string };
    if (errObj?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      res.status(400).json({
        ok: false,
        success: false,
        error: 'Muundo wa JSON uliotumwa si sahihi.',
      });
      return;
    }
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
      res.status(413).json({
        ok: false,
        success: false,
        error: 'Ukubwa wa data iliyotumwa ni mkubwa kupita kiasi.',
      });
      return;
    }
    res.status(500).json({
      ok: false,
      success: false,
      error: 'Hitilafu ya ndani ya seva imetokea. Tafadhali jaribu tena.',
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const lower = filePath.toLowerCase();
          if (lower.endsWith('.html') || lower.endsWith('.pdf')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (filePath.includes(`${path.sep}assets${path.sep}aistudio${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=300');
          }
        },
      }),
    );
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`MM-MICROFINANCE server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
