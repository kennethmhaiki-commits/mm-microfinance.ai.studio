import { getAuthHeaders } from './authApi';

export type SmsProviderCode = 'nextsms' | 'beem' | 'africastalking' | 'twilio' | 'custom';
export type SmsTriggerType = 'manual' | 'auto_24h' | 'receipt' | 'loan_approved' | 'test';
export type SmsEncodingType = 'GSM-7' | 'UCS-2';

export interface SupportedSmsProvider {
  code: SmsProviderCode;
  label: string;
  defaultEndpoint: string;
  requiredEnvVars: string[];
}

export interface SmsDispatchRecord {
  id: string;
  customerId: string;
  customerName: string;
  recipientPhone: string;
  carrier: string;
  senderId: string;
  encoding: SmsEncodingType;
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
  statusMessage: string;
}

export interface SmsGatewayStatus {
  ok: boolean;
  mode: 'live_api' | 'sandbox_api';
  provider: SmsProviderCode;
  providerLabel: string;
  senderId: string;
  apiKeyConfigured: boolean;
  secretConfigured: boolean;
  envSecretKeyName: string;
  signatureAlgorithm: string;
  ready: boolean;
  totalDispatchedToday?: number;
  totalFailedToday?: number;
  totalSegmentsToday?: number;
  successRatePct?: number;
  averageLatencyMs?: number;
  lastAutoRunAt?: string | null;
  lastAutoSentCount?: number;
  missingEnvVars?: string[];
  supportedProviders?: SupportedSmsProvider[];
  balance?: {
    supported: boolean;
    available: boolean;
    balanceText?: string;
    latencyMs?: number;
    error?: string;
  };
  recentDispatches?: SmsDispatchRecord[];
}

export interface SmsVerifyConnectionResult {
  ok: boolean;
  mode: 'live_api' | 'sandbox_api';
  provider: SmsProviderCode;
  providerLabel: string;
  senderId: string;
  connected: boolean;
  latencyMs: number;
  message: string;
  missingEnvVars?: string[];
  balance?: {
    supported: boolean;
    available: boolean;
    balanceText?: string;
    error?: string;
  };
}

export interface SendSmsPayload {
  customerId: string;
  customerName: string;
  recipientPhone: string;
  messageBody: string;
  senderId?: string;
  loanAmount?: number;
  repaymentAmount?: number;
  remainingBalance?: number;
  receiptNumber?: string;
}

export interface SendSmsResult {
  success: boolean;
  dispatchId: string;
  customerId: string;
  customerName: string;
  recipientPhone: string;
  carrier: string;
  senderId: string;
  encoding: SmsEncodingType;
  charsCount: number;
  segmentsCount: number;
  latencyMs: number;
  retryCount: number;
  gatewayReference: string;
  gatewayMode: 'live_api' | 'sandbox_api';
  provider?: SmsProviderCode;
  providerLabel?: string;
  secretConfigured: boolean;
  signatureDigest: string;
  sentAt: string;
  statusMessage: string;
  error?: string;
}

export interface SendBulkSmsResponse {
  ok: boolean;
  results: SendSmsResult[];
  totalSent: number;
  totalFailed: number;
  triggerType?: SmsTriggerType;
  error?: string;
}

export interface SmsTextAnalysis {
  encoding: SmsEncodingType;
  charsCount: number;
  segmentsCount: number;
  charsPerSegment: number;
  remainingInSegment: number;
  nonGsmChars: string[];
}

const GSM7_BASIC_CHARS = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1bÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
);
const GSM7_EXTENDED_CHARS = new Set('^{}\\[~]|€');

export function analyzeSmsText(text: string): SmsTextAnalysis {
  const clean = text || '';
  const nonGsmSet = new Set<string>();
  let gsmUnits = 0;

  for (const ch of clean) {
    if (GSM7_BASIC_CHARS.has(ch)) {
      gsmUnits += 1;
    } else if (GSM7_EXTENDED_CHARS.has(ch)) {
      gsmUnits += 2;
    } else {
      nonGsmSet.add(ch);
    }
  }

  if (nonGsmSet.size === 0) {
    const charsPerSegment = gsmUnits <= 160 ? 160 : 153;
    const segmentsCount = gsmUnits === 0 ? 1 : Math.ceil(gsmUnits / charsPerSegment);
    const remainingInSegment =
      gsmUnits === 0 ? 160 : segmentsCount * charsPerSegment - gsmUnits;
    return {
      encoding: 'GSM-7',
      charsCount: clean.length,
      segmentsCount,
      charsPerSegment,
      remainingInSegment,
      nonGsmChars: [],
    };
  }

  const len = Array.from(clean).length;
  const charsPerSegment = len <= 70 ? 70 : 67;
  const segmentsCount = len === 0 ? 1 : Math.ceil(len / charsPerSegment);
  const remainingInSegment = len === 0 ? 70 : segmentsCount * charsPerSegment - len;
  return {
    encoding: 'UCS-2',
    charsCount: len,
    segmentsCount,
    charsPerSegment,
    remainingInSegment,
    nonGsmChars: Array.from(nonGsmSet).slice(0, 8),
  };
}

export function normalizeToGsm7(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201A\u2039\u203A]/g, "'")
    .replace(/[\u201C\u201D\u201E\u00AB\u00BB]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/•|·/g, '-')
    .split('')
    .filter((ch) => GSM7_BASIC_CHARS.has(ch) || GSM7_EXTENDED_CHARS.has(ch))
    .join('');
}

export function detectTzNetworkLabel(rawPhone: string): string | null {
  const digits = rawPhone.replace(/\D/g, '');
  let normalized = '';
  if (digits.startsWith('002550') && digits.length === 15) normalized = `255${digits.slice(6)}`;
  else if (digits.startsWith('00255') && digits.length === 14) normalized = digits.slice(2);
  else if (digits.startsWith('2550') && digits.length === 13) normalized = `255${digits.slice(4)}`;
  else if (digits.length === 10 && digits.startsWith('0') && (digits[1] === '6' || digits[1] === '7')) {
    normalized = `255${digits.slice(1)}`;
  } else if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('7'))) {
    normalized = `255${digits}`;
  } else if (digits.startsWith('255') && digits.length === 12 && (digits[3] === '6' || digits[3] === '7')) {
    normalized = digits;
  }

  if (!/^255[67]\d{8}$/.test(normalized)) return null;
  const prefix2 = normalized.slice(3, 5);
  if (['74', '75', '76', '79'].includes(prefix2)) return `Vodacom (+${normalized})`;
  if (['65', '67', '71', '77'].includes(prefix2)) return `Yas / Tigo (+${normalized})`;
  if (['68', '69', '78'].includes(prefix2)) return `Airtel (+${normalized})`;
  if (['61', '62'].includes(prefix2)) return `Halotel (+${normalized})`;
  if (prefix2 === '73') return `TTCL (+${normalized})`;
  if (prefix2 === '66') return `Smile (+${normalized})`;
  return `Tanzania (+${normalized})`;
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchSmsGatewayStatus(checkBalance = false): Promise<SmsGatewayStatus> {
  const qs = checkBalance ? '?checkBalance=1' : '';
  const res = await fetch(`/api/sms/status${qs}`, {
    headers: { ...getAuthHeaders() },
  });
  const data = await parseJsonSafe<SmsGatewayStatus>(res);
  if (!res.ok || !data || !data.ok) {
    throw new Error('Imeshindwa kusoma hali ya SMS Gateway API.');
  }
  return data;
}

export async function verifySmsGatewayConnection(): Promise<SmsVerifyConnectionResult> {
  const res = await fetch('/api/sms/verify-connection', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
  });
  const data = await parseJsonSafe<SmsVerifyConnectionResult>(res);
  if (!res.ok || !data || !data.ok) {
    throw new Error('Imeshindwa kukagua muunganisho wa SMS API.');
  }
  return data;
}

export async function fetchSmsLogs(
  status: 'all' | 'accepted' | 'delivered' | 'failed' = 'all',
  query = '',
): Promise<{ logs: SmsDispatchRecord[] }> {
  const params = new URLSearchParams({ status });
  if (query.trim()) params.set('q', query.trim());
  const res = await fetch(`/api/sms/logs?${params.toString()}`, {
    headers: { ...getAuthHeaders() },
  });
  const data = await parseJsonSafe<{ ok: boolean; logs: SmsDispatchRecord[]; error?: string }>(res);
  if (!res.ok || !data || !data.ok) {
    throw new Error(data?.error || 'Imeshindwa kupakia kumbukumbu za SMS API.');
  }
  return { logs: data.logs };
}

export async function sendTestSmsViaApi(
  recipientPhone: string,
  messageBody?: string,
  senderId?: string,
  requireLive = false,
): Promise<SendSmsResult> {
  const res = await fetch('/api/sms/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ recipientPhone, messageBody, senderId, requireLive }),
  });
  const data = await parseJsonSafe<SendSmsResult>(res);
  if (!res.ok || !data || !data.success) {
    throw new Error(data?.error || data?.statusMessage || 'Imeshindwa kutuma SMS ya majaribio.');
  }
  return data;
}

export async function retrySmsDispatchViaApi(dispatchId: string): Promise<SendSmsResult> {
  const res = await fetch('/api/sms/retry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ dispatchId }),
  });
  const data = await parseJsonSafe<SendSmsResult>(res);
  if (!res.ok || !data || !data.success) {
    throw new Error(data?.error || data?.statusMessage || 'Imeshindwa kutuma tena SMS.');
  }
  return data;
}

export async function simulateSmsWebhookReceipt(
  reference: string,
  status: 'delivered' | 'failed' = 'delivered',
): Promise<{ ok: boolean; updated: boolean; reference: string | null }> {
  const res = await fetch('/api/sms/webhook-test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ reference, status }),
  });
  const data = await parseJsonSafe<{ ok: boolean; updated: boolean; reference: string | null; error?: string }>(
    res,
  );
  if (!res.ok || !data || !data.ok) {
    throw new Error(data?.error || 'Imeshindwa kuthibitisha Delivery Receipt (DLR).');
  }
  return data;
}

export async function sendSmsViaApi(
  payload: SendSmsPayload,
  triggerType: SmsTriggerType = 'manual',
  requireLive = false,
): Promise<SendSmsResult> {
  const res = await fetch('/api/sms/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ ...payload, triggerType, requireLive }),
  });
  const data = await parseJsonSafe<SendSmsResult>(res);
  if (!res.ok || !data || !data.success) {
    throw new Error(data?.error || data?.statusMessage || 'Imeshindwa kutuma SMS kupitia API.');
  }
  return data;
}

export async function sendBulkSmsViaApi(
  items: SendSmsPayload[],
  triggerType: SmsTriggerType = 'manual',
  senderId?: string,
  requireLive = false,
): Promise<SendBulkSmsResponse> {
  const res = await fetch('/api/sms/send-bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ items, triggerType, senderId, requireLive }),
  });
  const data = await parseJsonSafe<SendBulkSmsResponse>(res);
  if (!res.ok || !data || !data.ok || !data.results) {
    throw new Error(data?.error || 'Imeshindwa kutuma SMS za kundi kupitia API.');
  }
  return data;
}
