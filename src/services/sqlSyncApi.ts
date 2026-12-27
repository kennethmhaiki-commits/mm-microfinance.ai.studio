import { getFirebaseIdToken } from '../firebase';
import type {
  BankDebitTransaction,
  CompanySettings,
  Customer,
  DailyTask,
  Loan,
  LoanApplication,
  LoanType,
  MessageLog,
  Repayment,
  StaffAccount,
} from '../types';

export interface CloudSqlSnapshotInput {
  company: CompanySettings;
  loanTypes: LoanType[];
  customers: Customer[];
  loans: Loan[];
  repayments: Repayment[];
  tasks: DailyTask[];
  messageLogs: MessageLog[];
  applications: LoanApplication[];
  bankDebitTransactions: BankDebitTransaction[];
  staffAccounts?: StaffAccount[];
}

export interface CloudSqlHydratedSnapshot {
  company: CompanySettings | null;
  loanTypes: LoanType[];
  customers: Customer[];
  loans: Loan[];
  repayments: Repayment[];
  tasks: DailyTask[];
  messageLogs: MessageLog[];
  loanApplications: LoanApplication[];
  bankDebitTransactions: BankDebitTransaction[];
  staffAccounts: StaffAccount[];
}

function stripSqlMeta<T extends Record<string, unknown>>(
  row: T,
  ownerId: string,
): Omit<T, 'userId' | 'createdAt' | 'updatedAt'> & { ownerId: string } {
  const { userId: _userId, createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = row;
  return {
    ...rest,
    ownerId,
  } as Omit<T, 'userId' | 'createdAt' | 'updatedAt'> & { ownerId: string };
}

export async function fetchSnapshotFromCloudSql(
  ownerId: string,
): Promise<CloudSqlHydratedSnapshot | null> {
  const token = await getFirebaseIdToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/sql/snapshot', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      snapshot?: {
        company?: Record<string, unknown> | null;
        loanTypes?: Array<Record<string, unknown>>;
        customers?: Array<Record<string, unknown>>;
        loans?: Array<Record<string, unknown>>;
        repayments?: Array<Record<string, unknown>>;
        tasks?: Array<Record<string, unknown>>;
        messageLogs?: Array<Record<string, unknown>>;
        applications?: Array<Record<string, unknown>>;
        bankDebitTransactions?: Array<Record<string, unknown>>;
        staffAccounts?: Array<Record<string, unknown>>;
      };
    };
    if (!data.ok || !data.snapshot) return null;
    const s = data.snapshot;
    return {
      company: s.company
        ? (stripSqlMeta(s.company, ownerId) as unknown as CompanySettings)
        : null,
      loanTypes: (s.loanTypes || []).map(
        (r) => stripSqlMeta(r, ownerId) as unknown as LoanType,
      ),
      customers: (s.customers || []).map(
        (r) => stripSqlMeta(r, ownerId) as unknown as Customer,
      ),
      loans: (s.loans || []).map((r) => stripSqlMeta(r, ownerId) as unknown as Loan),
      repayments: (s.repayments || []).map(
        (r) => stripSqlMeta(r, ownerId) as unknown as Repayment,
      ),
      tasks: (s.tasks || []).map((r) => stripSqlMeta(r, ownerId) as unknown as DailyTask),
      messageLogs: (s.messageLogs || []).map(
        (r) => stripSqlMeta(r, ownerId) as unknown as MessageLog,
      ),
      loanApplications: (s.applications || []).map(
        (r) => stripSqlMeta(r, ownerId) as unknown as LoanApplication,
      ),
      bankDebitTransactions: (s.bankDebitTransactions || []).map(
        (r) => stripSqlMeta(r, ownerId) as unknown as BankDebitTransaction,
      ),
      staffAccounts: (s.staffAccounts || []).map(
        (r) => stripSqlMeta(r, ownerId) as unknown as StaffAccount,
      ),
    };
  } catch {
    return null;
  }
}

export async function ensureCloudSqlUserRegistered(): Promise<boolean> {
  const token = await getFirebaseIdToken();
  if (!token) return false;
  try {
    const res = await fetch('/api/sql/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function syncSnapshotToCloudSql(
  snapshot: CloudSqlSnapshotInput,
): Promise<{ ok: boolean; syncedCount?: number }> {
  const token = await getFirebaseIdToken();
  if (!token) return { ok: false };
  try {
    const res = await fetch('/api/sql/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(snapshot),
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as { ok: boolean; syncedCount?: number };
  } catch {
    return { ok: false };
  }
}

export async function deleteRepaymentFromCloudSql(repaymentId: string): Promise<boolean> {
  const token = await getFirebaseIdToken();
  if (!token || !repaymentId) return false;
  try {
    const res = await fetch(`/api/sql/repayments/${encodeURIComponent(repaymentId)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteCustomerFromCloudSql(
  customerId: string,
  loanIds: string[] = [],
): Promise<boolean> {
  const token = await getFirebaseIdToken();
  if (!token || !customerId) return false;
  try {
    const res = await fetch(`/api/sql/customers/${encodeURIComponent(customerId)}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ loanIds }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
