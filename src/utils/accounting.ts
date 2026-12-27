import { CompanySettings, Customer, Loan, Repayment } from '../types';
import {
  getLoanInstallmentsWithStatus,
  getLoanPaidTotal,
  getLoanRemainingBalance,
  todayISO,
} from './finance';
import {
  calculateMonthlyPaye,
  classifyExpenseGroup,
  TRA_AMT_RATE,
  TRA_CORPORATE_TAX_RATE,
  TRA_SDL_RATE,
  TraPaymentMethod,
  TraStoreState,
} from './traTax';
import type { CapitalInjection } from './capital';

export type AccountCategory = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type NormalBalance = 'debit' | 'credit';

export interface ChartAccount {
  code: string;
  name: string;
  category: AccountCategory;
  normalBalance: NormalBalance;
  description: string;
}

export const CHART_OF_ACCOUNTS: ChartAccount[] = [
  // 1000 - MALI (ASSETS)
  {
    code: '1010',
    name: 'Fedha Taslimu (Cash)',
    category: 'asset',
    normalBalance: 'debit',
    description: 'Fedha taslimu zilizopo ofisini / sandukuni.',
  },
  {
    code: '1020',
    name: 'Akaunti ya Benki (Bank)',
    category: 'asset',
    normalBalance: 'debit',
    description: 'Salio kwenye akaunti za benki za kampuni (NMB, CRDB, EXIM, n.k.).',
  },
  {
    code: '1030',
    name: 'Mitandao ya Simu (Mobile Money)',
    category: 'asset',
    normalBalance: 'debit',
    description: 'Salio la M-Pesa, Mixx by Yas, Airtel Money, Halopesa.',
  },
  {
    code: '1200',
    name: 'Mikopo kwa Wateja (Loans Receivable)',
    category: 'asset',
    normalBalance: 'debit',
    description: 'Mtaji wa mikopo (Principal) unaodaiwa kutoka kwa wateja.',
  },
  {
    code: '1500',
    name: 'Mali za Kudumu (Fixed Assets)',
    category: 'asset',
    normalBalance: 'debit',
    description: 'Samani, kompyuta, magari, pikipiki na vifaa vya ofisi.',
  },
  {
    code: '1510',
    name: 'Uchakavu Uliokusanyika (Acc. Depreciation)',
    category: 'asset',
    normalBalance: 'credit',
    description: 'Punguzo la thamani ya mali za kudumu (Contra-Asset).',
  },

  // 2000 - MADENI (LIABILITIES)
  {
    code: '2110',
    name: 'Madeni ya Malipo ya Uendeshaji (Payables)',
    category: 'liability',
    normalBalance: 'credit',
    description: 'Matumizi ya ofisi na mengine yaliyoandikwa lakini hayajalipwa.',
  },
  {
    code: '2120',
    name: 'Mishahara Inayodaiwa (Salaries Payable)',
    category: 'liability',
    normalBalance: 'credit',
    description: 'Mishahara halisi ya wafanyakazi ambayo bado haijalipwa.',
  },
  {
    code: '2210',
    name: 'PAYE Inayodaiwa TRA',
    category: 'liability',
    normalBalance: 'credit',
    description: 'Kodi ya mapato ya wafanyakazi inayopaswa kuwasilishwa TRA.',
  },
  {
    code: '2220',
    name: 'SDL Inayodaiwa TRA (3.5%)',
    category: 'liability',
    normalBalance: 'credit',
    description: 'Skills Development Levy inayopaswa kuwasilishwa TRA.',
  },
  {
    code: '2230',
    name: 'Makato Mengine ya Wafanyakazi',
    category: 'liability',
    normalBalance: 'credit',
    description: 'NSSF/PSSSF, bima au makato mengine yaliyokatwa kwenye mishahara.',
  },
  {
    code: '2240',
    name: 'VAT Inayodaiwa / (Rejesho la TRA)',
    category: 'liability',
    normalBalance: 'credit',
    description: 'Salio la malipo na deni la VAT kwa TRA.',
  },
  {
    code: '2300',
    name: 'Mikopo ya Benki / Wawekezaji (Borrowings)',
    category: 'liability',
    normalBalance: 'credit',
    description: 'Fedha zilizokopwa na kampuni kutoka benki au wawekezaji.',
  },

  // 3000 - MTAJI (EQUITY)
  {
    code: '3010',
    name: 'Mtaji wa Mmiliki / Wanahisa',
    category: 'equity',
    normalBalance: 'credit',
    description: 'Fedha au mali zilizowekezwa na wamiliki wa biashara.',
  },
  {
    code: '3020',
    name: 'Faida Iliyobakizwa (Retained Earnings)',
    category: 'equity',
    normalBalance: 'credit',
    description: 'Faida ya vipindi vilivyopita na salio la kufungulia.',
  },
  {
    code: '3030',
    name: 'Uchukuaji wa Mmiliki (Drawings)',
    category: 'equity',
    normalBalance: 'debit',
    description: 'Fedha zilizochukuliwa na mmiliki kwa matumizi binafsi.',
  },

  // 4000 - MAPATO (INCOME)
  {
    code: '4010',
    name: 'Mapato ya Riba ya Mikopo (Interest Income)',
    category: 'income',
    normalBalance: 'credit',
    description: 'Sehemu ya riba iliyopokelewa kwenye marejesho ya wateja.',
  },
  {
    code: '4020',
    name: 'Mapato ya Adhabu (Penalty Income)',
    category: 'income',
    normalBalance: 'credit',
    description: 'Adhabu za kuchelewa marejesho zilizopokelewa.',
  },
  {
    code: '4030',
    name: 'Ada za Huduma na Mapato Mengine',
    category: 'income',
    normalBalance: 'credit',
    description: 'Ada za fomu, uchakataji na mapato mengine ya biashara.',
  },

  // 5000 - MATUMIZI (EXPENSES)
  {
    code: '5010',
    name: 'Mishahara na Posho za Wafanyakazi',
    category: 'expense',
    normalBalance: 'debit',
    description: 'Mishahara ghafi pamoja na posho za wafanyakazi.',
  },
  {
    code: '5020',
    name: 'Gharama ya SDL (3.5% Mwajiri)',
    category: 'expense',
    normalBalance: 'debit',
    description: 'Kodi ya SDL inayolipwa na mwajiri juu ya mishahara ghafi.',
  },
  {
    code: '5100',
    name: 'Matumizi ya Ofisi (Office Expenses)',
    category: 'expense',
    normalBalance: 'debit',
    description: 'Pango, umeme, maji, internet, SMS API, vifaa vya ofisi, leseni.',
  },
  {
    code: '5200',
    name: 'Matumizi Mengine ya Uendeshaji',
    category: 'expense',
    normalBalance: 'debit',
    description: 'Usafiri, ada za benki, ushauri, matangazo na ustawi wa wafanyakazi.',
  },
  {
    code: '5300',
    name: 'Uchakavu wa Mali (Depreciation Expense)',
    category: 'expense',
    normalBalance: 'debit',
    description: 'Gharama ya kupungua kwa thamani ya mali za kudumu.',
  },
  {
    code: '5400',
    name: 'Hasara ya Madeni Mabaya (Bad Debts)',
    category: 'expense',
    normalBalance: 'debit',
    description: 'Mikopo isiyoweza kulipika au marekebisho ya madeni.',
  },
];

export const ACCOUNT_MAP: Record<string, ChartAccount> = Object.fromEntries(
  CHART_OF_ACCOUNTS.map((a) => [a.code, a]),
);

export const ACCOUNT_CATEGORY_LABELS: Record<AccountCategory, string> = {
  asset: 'Mali (Assets)',
  liability: 'Madeni (Liabilities)',
  equity: 'Mtaji (Equity)',
  income: 'Mapato (Income)',
  expense: 'Matumizi (Expenses)',
};

export interface OpeningBalances {
  asOfDate: string;
  cash1010: number;
  bank1020: number;
  mobileMoney1030: number;
  loansReceivable1200: number;
  fixedAssets1500: number;
  accDepreciation1510: number;
  payables2110: number;
  borrowings2300: number;
  ownerCapital3010: number;
  retainedEarnings3020: number;
}

export interface ManualJournalEntry {
  id: string;
  date: string;
  reference: string;
  description: string;
  debitAccountCode: string;
  creditAccountCode: string;
  amount: number;
  cashFlowSection?: 'operating' | 'investing' | 'financing';
  createdAt: string;
}

export interface AccountingStoreState {
  openingBalances: OpeningBalances;
  manualEntries: ManualJournalEntry[];
  disbursementMethod: TraPaymentMethod;
  notes: string;
}

const ACCOUNTING_STORE_KEY = 'mm_accounting_store_v1';

export function getDefaultOpeningBalances(): OpeningBalances {
  const year = new Date().getFullYear();
  return {
    asOfDate: `${year}-01-01`,
    cash1010: 0,
    bank1020: 0,
    mobileMoney1030: 0,
    loansReceivable1200: 0,
    fixedAssets1500: 0,
    accDepreciation1510: 0,
    payables2110: 0,
    borrowings2300: 0,
    ownerCapital3010: 0,
    retainedEarnings3020: 0,
  };
}

export function loadAccountingStore(): AccountingStoreState {
  const fallback: AccountingStoreState = {
    openingBalances: getDefaultOpeningBalances(),
    manualEntries: [],
    disbursementMethod: 'bank',
    notes: '',
  };
  try {
    const raw = localStorage.getItem(ACCOUNTING_STORE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AccountingStoreState>;
    return {
      openingBalances: {
        ...getDefaultOpeningBalances(),
        ...(parsed.openingBalances || {}),
      },
      manualEntries: Array.isArray(parsed.manualEntries) ? parsed.manualEntries : [],
      disbursementMethod:
        parsed.disbursementMethod === 'cash' ||
        parsed.disbursementMethod === 'bank' ||
        parsed.disbursementMethod === 'mobile_money'
          ? parsed.disbursementMethod
          : 'bank',
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    };
  } catch {
    return fallback;
  }
}

export function saveAccountingStore(state: AccountingStoreState): void {
  try {
    localStorage.setItem(ACCOUNTING_STORE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export type AccountingSourceType =
  | 'opening'
  | 'loan_disbursement'
  | 'repayment'
  | 'fee_income'
  | 'office_expense'
  | 'other_expense'
  | 'payroll'
  | 'vat_payment'
  | 'capital_injection'
  | 'manual';

export interface JournalLine {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
}

export interface JournalEntry {
  id: string;
  date: string;
  reference: string;
  description: string;
  source: AccountingSourceType;
  lines: JournalLine[];
  totalDebit: number;
  totalCredit: number;
  cashFlowSection?: 'operating' | 'investing' | 'financing';
}

export interface CashBookRow {
  id: string;
  date: string;
  reference: string;
  description: string;
  channel: TraPaymentMethod;
  channelLabel: string;
  inflow: number;
  outflow: number;
  runningBalance: number;
  source: AccountingSourceType;
}

export interface LedgerRow {
  id: string;
  date: string;
  reference: string;
  description: string;
  debit: number;
  credit: number;
  runningBalance: number;
  source: AccountingSourceType;
}

export interface TrialBalanceRow {
  code: string;
  name: string;
  category: AccountCategory;
  normalBalance: NormalBalance;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
  closingSigned: number;
}

export interface LoanAgingRow {
  loanId: string;
  customerName: string;
  customerPhone: string;
  loanTypeName: string;
  startDate: string;
  endDate: string;
  principal: number;
  principalOutstanding: number;
  totalOutstanding: number;
  daysOverdue: number;
  bucket: 'current' | '1_30' | '31_60' | '61_90' | 'over_90';
  bucketLabel: string;
  provisionRatePct: number;
  provisionAmount: number;
}

export interface AccountingReport {
  periodStart: string;
  periodEnd: string;
  periodLabel: string;
  // All journal entries within period [start..end]
  periodJournal: JournalEntry[];
  periodJournalTotalDebit: number;
  periodJournalTotalCredit: number;
  periodJournalBalanced: boolean;
  // Opening balances offset if user hasn't finished filling Owner Capital
  openingAutoOffset: number;
  // Cash Book (period)
  cashOpeningBalance: number;
  cashRows: CashBookRow[];
  cashTotalInflow: number;
  cashTotalOutflow: number;
  cashClosingBalance: number;
  cashByChannel: {
    cash: number;
    bank: number;
    mobile_money: number;
    total: number;
  };
  // Trial Balance (cumulative up to periodEnd)
  trialBalanceRows: TrialBalanceRow[];
  trialTotalDebit: number;
  trialTotalCredit: number;
  trialBalanced: boolean;
  // General Ledger helper (computed across all accounts for period)
  ledgersByAccount: Record<
    string,
    {
      account: ChartAccount;
      openingBalance: number;
      rows: LedgerRow[];
      totalDebit: number;
      totalCredit: number;
      closingBalance: number;
    }
  >;
  // Income Statement (P&L for period)
  incomeStatement: {
    interestIncome: number;
    penaltyIncome: number;
    feeIncome: number;
    totalIncome: number;
    salariesExpense: number;
    sdlExpense: number;
    officeExpense: number;
    otherExpense: number;
    depreciationExpense: number;
    badDebtExpense: number;
    totalExpenses: number;
    officeExpenseBreakdown: { category: string; amount: number }[];
    otherExpenseBreakdown: { category: string; amount: number }[];
    profitBeforeTax: number;
    estimatedTax: number;
    taxRegimeLabel: string;
    netProfitAfterTax: number;
    netMarginPct: number;
  };
  // Balance Sheet (as of periodEnd)
  balanceSheet: {
    cash1010: number;
    bank1020: number;
    mobileMoney1030: number;
    totalCash: number;
    loansReceivable1200: number;
    fixedAssets1500: number;
    accDepreciation1510: number;
    netFixedAssets: number;
    totalAssets: number;
    payables2110: number;
    salariesPayable2120: number;
    payePayable2210: number;
    sdlPayable2220: number;
    otherPayrollPayable2230: number;
    vatPayable2240: number;
    borrowings2300: number;
    totalLiabilities: number;
    ownerCapital3010: number;
    retainedEarnings3020: number;
    drawings3030: number;
    currentYearNetProfit: number;
    totalEquity: number;
    totalLiabilitiesAndEquity: number;
    difference: number;
    balanced: boolean;
  };
  // Cash Flow Statement (for period)
  cashFlow: {
    openingCash: number;
    // Operating
    interestAndFeesReceived: number;
    principalRecovered: number;
    loansDisbursed: number;
    salariesPaid: number;
    expensesPaid: number;
    taxesPaid: number;
    otherOperatingNet: number;
    netOperating: number;
    // Investing
    fixedAssetsNet: number;
    netInvesting: number;
    // Financing
    capitalAndBorrowingsNet: number;
    drawingsPaid: number;
    netFinancing: number;
    // Totals
    netCashChange: number;
    closingCash: number;
    reconciledToCashBook: boolean;
  };
  // Loan Aging (as of today / periodEnd)
  loanAging: {
    rows: LoanAgingRow[];
    buckets: {
      key: LoanAgingRow['bucket'];
      label: string;
      count: number;
      principalOutstanding: number;
      totalOutstanding: number;
      provisionRatePct: number;
      provisionAmount: number;
    }[];
    totalPrincipalOutstanding: number;
    totalBalanceOutstanding: number;
    totalProvision: number;
    par30Pct: number;
  };
}

function channelToAccountCode(method?: TraPaymentMethod): string {
  if (method === 'cash') return '1010';
  if (method === 'mobile_money') return '1030';
  return '1020';
}

function accountCodeToChannel(code: string): TraPaymentMethod | null {
  if (code === '1010') return 'cash';
  if (code === '1020') return 'bank';
  if (code === '1030') return 'mobile_money';
  return null;
}

function channelLabel(method: TraPaymentMethod): string {
  if (method === 'cash') return 'Fedha Taslimu';
  if (method === 'mobile_money') return 'Mitandao ya Simu';
  return 'Benki';
}

function makeLine(accountCode: string, debit: number, credit: number): JournalLine {
  const acc = ACCOUNT_MAP[accountCode];
  return {
    accountCode,
    accountName: acc?.name || accountCode,
    debit: Math.max(0, Math.round(debit)),
    credit: Math.max(0, Math.round(credit)),
  };
}

function makeEntry(
  id: string,
  date: string,
  reference: string,
  description: string,
  source: AccountingSourceType,
  rawLines: JournalLine[],
  cashFlowSection?: 'operating' | 'investing' | 'financing',
): JournalEntry | null {
  const lines = rawLines.filter((l) => l.debit > 0 || l.credit > 0);
  if (lines.length === 0) return null;
  const totalDebit = lines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = lines.reduce((s, l) => s + l.credit, 0);
  if (totalDebit === 0 && totalCredit === 0) return null;
  return {
    id,
    date,
    reference,
    description,
    source,
    lines,
    totalDebit,
    totalCredit,
    cashFlowSection,
  };
}

function getLastDayOfMonthISO(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Math.min(12, Math.max(1, Number(mStr) || 1));
  const last = new Date(y, m, 0).getDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
}

function diffDaysBetween(fromISO: string, toISO: string): number {
  const [fy, fm, fd] = fromISO.split('-').map(Number);
  const [ty, tm, td] = toISO.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  return Math.max(0, Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000));
}

function signedDeltaForAccount(account: ChartAccount, debit: number, credit: number): number {
  return account.normalBalance === 'debit' ? debit - credit : credit - debit;
}

export const SOURCE_LABELS: Record<AccountingSourceType, string> = {
  opening: 'Salio la Kufungulia',
  loan_disbursement: 'Utoaji wa Mkopo',
  repayment: 'Rejesho la Mkopo',
  fee_income: 'Ada / Mapato Mengine',
  office_expense: 'Matumizi ya Ofisi',
  other_expense: 'Matumizi Mengine',
  payroll: 'Mishahara (Payroll)',
  vat_payment: 'Malipo ya VAT',
  capital_injection: 'Ongezeko la Mtaji',
  manual: 'Ingizo la Mwongozo',
};

export function computeAccountingReport(params: {
  company: CompanySettings;
  customers: Customer[];
  loans: Loan[];
  repayments: Repayment[];
  traStore: TraStoreState;
  accountingStore: AccountingStoreState;
  capitalInjections?: CapitalInjection[];
  periodStart: string;
  periodEnd: string;
  periodLabel: string;
}): AccountingReport {
  const {
    customers,
    loans,
    repayments,
    traStore,
    accountingStore,
    capitalInjections = [],
    periodStart,
    periodEnd,
    periodLabel,
  } = params;

  const customerMap = new Map<string, Customer>();
  for (const c of customers) customerMap.set(c.id, c);

  const loanMap = new Map<string, Loan>();
  for (const l of loans) loanMap.set(l.id, l);

  const ob = accountingStore.openingBalances;
  const disbursementAcc = channelToAccountCode(accountingStore.disbursementMethod);

  // 1. Build ALL double-entry journal entries across time (filtered <= periodEnd for cumulative state)
  const allEntries: JournalEntry[] = [];

  // 1a. Opening Balances entry
  const openingDebits =
    Math.max(0, Math.round(ob.cash1010)) +
    Math.max(0, Math.round(ob.bank1020)) +
    Math.max(0, Math.round(ob.mobileMoney1030)) +
    Math.max(0, Math.round(ob.loansReceivable1200)) +
    Math.max(0, Math.round(ob.fixedAssets1500));

  const openingCredits =
    Math.max(0, Math.round(ob.accDepreciation1510)) +
    Math.max(0, Math.round(ob.payables2110)) +
    Math.max(0, Math.round(ob.borrowings2300)) +
    Math.max(0, Math.round(ob.ownerCapital3010)) +
    Math.max(0, Math.round(ob.retainedEarnings3020));

  const openingAutoOffset = openingDebits - openingCredits;

  if (openingDebits > 0 || openingCredits > 0) {
    const lines: JournalLine[] = [
      makeLine('1010', ob.cash1010, 0),
      makeLine('1020', ob.bank1020, 0),
      makeLine('1030', ob.mobileMoney1030, 0),
      makeLine('1200', ob.loansReceivable1200, 0),
      makeLine('1500', ob.fixedAssets1500, 0),
      makeLine('1510', 0, ob.accDepreciation1510),
      makeLine('2110', 0, ob.payables2110),
      makeLine('2300', 0, ob.borrowings2300),
      makeLine('3010', 0, ob.ownerCapital3010),
      makeLine('3020', 0, ob.retainedEarnings3020),
    ];
    if (openingAutoOffset > 0) {
      lines.push(makeLine('3020', 0, openingAutoOffset));
    } else if (openingAutoOffset < 0) {
      lines.push(makeLine('3020', Math.abs(openingAutoOffset), 0));
    }
    const entry = makeEntry(
      'op_001',
      ob.asOfDate || `${new Date().getFullYear()}-01-01`,
      'OPENING',
      'Salio la Kufungulia Vitabu (Opening Balances)',
      'opening',
      lines,
    );
    if (entry) allEntries.push(entry);
  }

  // 1b. Loan Disbursements
  for (const loan of loans) {
    const amt = Math.max(0, Math.round(Number(loan.principal) || 0));
    if (amt <= 0) continue;
    const date = loan.startDate || todayISO();
    const cust = customerMap.get(loan.customerId);
    const entry = makeEntry(
      `disb_${loan.id}`,
      date,
      loan.id.replace(/^loan_/i, 'LN-').slice(0, 14).toUpperCase(),
      `Utoaji wa Mkopo: ${cust?.fullName || 'Mteja'} (${loan.loanTypeName || 'Mkopo'})`,
      'loan_disbursement',
      [makeLine('1200', amt, 0), makeLine(disbursementAcc, 0, amt)],
      'operating',
    );
    if (entry) allEntries.push(entry);
  }

  // 1c. Repayments (split into Principal, Interest, Penalty)
  for (const rep of repayments) {
    const p = Math.max(0, Math.round(Number(rep.principalPortion) || 0));
    const intr = Math.max(0, Math.round(Number(rep.interestPortion) || 0));
    const pen = Math.max(0, Math.round(Number(rep.penaltyPortion) || 0));
    const totalSplit = p + intr + pen;
    const rawAmt = Math.max(0, Math.round(Number(rep.amount) || 0));
    const cashIn = totalSplit > 0 ? totalSplit : rawAmt;
    if (cashIn <= 0) continue;
    const pFinal = totalSplit > 0 ? p : rawAmt;
    const cashCode = channelToAccountCode(rep.paymentMethod);
    const cust = customerMap.get(rep.customerId);
    const entry = makeEntry(
      `rep_${rep.id}`,
      rep.paymentDate || todayISO(),
      rep.receiptNumber || rep.id.slice(0, 10),
      `Rejesho la Mkopo: ${cust?.fullName || 'Mteja'}`,
      'repayment',
      [
        makeLine(cashCode, cashIn, 0),
        makeLine('1200', 0, pFinal),
        makeLine('4010', 0, intr),
        makeLine('4020', 0, pen),
      ],
      'operating',
    );
    if (entry) allEntries.push(entry);
  }

  // 1d. Fee Income from TRA VAT adjustments (monthly)
  for (const adj of Object.values(traStore.vatAdjustments || {})) {
    const amt = Math.max(0, Math.round(Number(adj.taxableFeeIncome) || 0));
    if (amt <= 0 || !adj.periodKey) continue;
    const date = getLastDayOfMonthISO(adj.periodKey);
    const entry = makeEntry(
      `fee_${adj.periodKey}`,
      date,
      `FEE-${adj.periodKey}`,
      `Ada za Huduma na Mapato Mengine (${adj.periodKey})`,
      'fee_income',
      [makeLine('1020', amt, 0), makeLine('4030', 0, amt)],
      'operating',
    );
    if (entry) allEntries.push(entry);
  }

  // 1e. Office & Other Expenses from TRA / OfficeExpenses shared store
  const officeExpByCat = new Map<string, number>();
  const otherExpByCat = new Map<string, number>();

  for (const exp of traStore.expenses || []) {
    const amt = Math.max(0, Math.round(Number(exp.amount) || 0));
    if (amt <= 0) continue;
    const group = classifyExpenseGroup(exp);
    const isOffice = group === 'office';
    const expCode = isOffice ? '5100' : '5200';
    const isPaid = exp.paymentStatus !== 'pending';
    const creditCode = isPaid ? channelToAccountCode(exp.paymentMethod || 'bank') : '2110';
    const date = isPaid && exp.paidDate ? exp.paidDate : exp.date || todayISO();
    const entry = makeEntry(
      `exp_${exp.id}`,
      date,
      exp.receiptRef || `EXP-${exp.id.slice(-5).toUpperCase()}`,
      `${exp.category}: ${exp.description || (isOffice ? 'Matumizi ya ofisi' : 'Matumizi mengine')}`,
      isOffice ? 'office_expense' : 'other_expense',
      [makeLine(expCode, amt, 0), makeLine(creditCode, 0, amt)],
      'operating',
    );
    if (entry) allEntries.push(entry);

    if (date >= periodStart && date <= periodEnd) {
      const target = isOffice ? officeExpByCat : otherExpByCat;
      target.set(exp.category || 'Mengineyo', (target.get(exp.category || 'Mengineyo') || 0) + amt);
    }
  }

  // 1f. Payroll (Salaries + Allowances + Employer SDL)
  for (const p of traStore.payroll || []) {
    const gross = Math.max(0, Math.round(Number(p.grossSalary) || 0));
    const allowances = Math.max(0, Math.round(Number(p.allowances) || 0));
    const totalEmol = gross + allowances;
    if (totalEmol <= 0) continue;
    const paye = calculateMonthlyPaye(gross, p.secondaryEmployment);
    const sdl = traStore.profile.sdlApplicable ? Math.round(gross * TRA_SDL_RATE) : 0;
    const otherDed = Math.max(0, Math.round(Number(p.otherDeductions) || 0));
    const netPay = Math.max(0, totalEmol - paye - otherDed);
    // Keep exact balance even if deductions exceed totalEmol
    const totalPayeAdjusted = Math.min(paye, totalEmol);
    const totalOtherAdjusted = Math.min(otherDed, Math.max(0, totalEmol - totalPayeAdjusted));
    const isPaid = p.paymentStatus === 'paid';
    const netCreditCode = isPaid ? channelToAccountCode(p.paymentMethod || 'bank') : '2120';
    const date =
      isPaid && p.paidDate ? p.paidDate : getLastDayOfMonthISO(p.periodMonth || todayISO().slice(0, 7));

    const entry = makeEntry(
      `pay_${p.id}`,
      date,
      p.paymentRef || `PAY-${p.periodMonth}`,
      `Mshahara: ${p.employeeName}${p.roleTitle ? ` (${p.roleTitle})` : ''}`,
      'payroll',
      [
        makeLine('5010', totalEmol, 0),
        makeLine('5020', sdl, 0),
        makeLine('2210', 0, totalPayeAdjusted),
        makeLine('2220', 0, sdl),
        makeLine('2230', 0, totalOtherAdjusted),
        makeLine(netCreditCode, 0, netPay),
      ],
      'operating',
    );
    if (entry) allEntries.push(entry);
  }

  // 1g. VAT Payments (only paid remittances reduce cash & VAT liability)
  for (const v of traStore.vatPayments || []) {
    const amt = Math.max(0, Math.round(Number(v.amount) || 0));
    if (amt <= 0 || v.paymentStatus === 'pending') continue;
    const creditCode = channelToAccountCode(v.paymentMethod || 'bank');
    const date = v.date || todayISO();
    const entry = makeEntry(
      `vat_${v.id}`,
      date,
      v.controlNumber || `VAT-${v.periodMonth}`,
      `Malipo ya VAT (TRA): ${v.description || v.periodMonth}`,
      'vat_payment',
      [makeLine('2240', amt, 0), makeLine(creditCode, 0, amt)],
      'operating',
    );
    if (entry) allEntries.push(entry);
  }

  // 1h. Capital Injections from Mtaji wa Mikopo module (Dr Cash/Bank/Mobile, Cr 3010 Owner Capital)
  for (const cap of capitalInjections) {
    const amt = Math.max(0, Math.round(Number(cap.amount) || 0));
    if (amt <= 0) continue;
    const cashCode = channelToAccountCode(cap.channel || 'bank');
    const periodDesc =
      cap.periodType === 'year' ? `Mwaka ${cap.periodKey}` : `Mwezi ${cap.periodKey}`;
    const entry = makeEntry(
      `cap_${cap.id}`,
      cap.date || todayISO(),
      cap.reference || `CAP-${cap.periodKey}`,
      `${cap.source || 'Ongezeko la Mtaji'} (${periodDesc})${cap.notes ? ` — ${cap.notes}` : ''}`,
      'capital_injection',
      [makeLine(cashCode, amt, 0), makeLine('3010', 0, amt)],
      'financing',
    );
    if (entry) allEntries.push(entry);
  }

  // 1i. Manual Double-Entry Journals
  for (const m of accountingStore.manualEntries || []) {
    const amt = Math.max(0, Math.round(Number(m.amount) || 0));
    if (amt <= 0 || !m.debitAccountCode || !m.creditAccountCode) continue;
    if (m.debitAccountCode === m.creditAccountCode) continue;
    const entry = makeEntry(
      `man_${m.id}`,
      m.date || todayISO(),
      m.reference || `JV-${m.id.slice(-4).toUpperCase()}`,
      m.description || 'Ingizo la Mwongozo',
      'manual',
      [makeLine(m.debitAccountCode, amt, 0), makeLine(m.creditAccountCode, 0, amt)],
      m.cashFlowSection || 'operating',
    );
    if (entry) allEntries.push(entry);
  }

  // Sort chronologically, keeping opening entry first on same date
  allEntries.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.source === 'opening' && b.source !== 'opening') return -1;
    if (b.source === 'opening' && a.source !== 'opening') return 1;
    return a.reference.localeCompare(b.reference);
  });

  // 2. Split into before-period, in-period, and cumulative (<= periodEnd)
  const beforeEntries = allEntries.filter((e) => e.date < periodStart);
  const periodJournal = allEntries.filter((e) => e.date >= periodStart && e.date <= periodEnd);
  const cumulativeEntries = allEntries.filter((e) => e.date <= periodEnd);

  const periodJournalTotalDebit = periodJournal.reduce((s, e) => s + e.totalDebit, 0);
  const periodJournalTotalCredit = periodJournal.reduce((s, e) => s + e.totalCredit, 0);

  // 3. Compute Ledgers & Trial Balance
  const openingSignedByAcc = new Map<string, number>();
  const periodDrByAcc = new Map<string, number>();
  const periodCrByAcc = new Map<string, number>();
  const cumDrByAcc = new Map<string, number>();
  const cumCrByAcc = new Map<string, number>();

  for (const acc of CHART_OF_ACCOUNTS) {
    openingSignedByAcc.set(acc.code, 0);
    periodDrByAcc.set(acc.code, 0);
    periodCrByAcc.set(acc.code, 0);
    cumDrByAcc.set(acc.code, 0);
    cumCrByAcc.set(acc.code, 0);
  }

  for (const e of beforeEntries) {
    for (const l of e.lines) {
      const acc = ACCOUNT_MAP[l.accountCode];
      if (!acc) continue;
      openingSignedByAcc.set(
        l.accountCode,
        (openingSignedByAcc.get(l.accountCode) || 0) + signedDeltaForAccount(acc, l.debit, l.credit),
      );
    }
  }

  for (const e of periodJournal) {
    for (const l of e.lines) {
      periodDrByAcc.set(l.accountCode, (periodDrByAcc.get(l.accountCode) || 0) + l.debit);
      periodCrByAcc.set(l.accountCode, (periodCrByAcc.get(l.accountCode) || 0) + l.credit);
    }
  }

  for (const e of cumulativeEntries) {
    for (const l of e.lines) {
      cumDrByAcc.set(l.accountCode, (cumDrByAcc.get(l.accountCode) || 0) + l.debit);
      cumCrByAcc.set(l.accountCode, (cumCrByAcc.get(l.accountCode) || 0) + l.credit);
    }
  }

  const trialBalanceRows: TrialBalanceRow[] = [];
  let trialTotalDebit = 0;
  let trialTotalCredit = 0;

  for (const acc of CHART_OF_ACCOUNTS) {
    const cumDr = cumDrByAcc.get(acc.code) || 0;
    const cumCr = cumCrByAcc.get(acc.code) || 0;
    const netDrMinusCr = cumDr - cumCr;
    const closingDebit = netDrMinusCr > 0 ? netDrMinusCr : 0;
    const closingCredit = netDrMinusCr < 0 ? -netDrMinusCr : 0;
    trialTotalDebit += closingDebit;
    trialTotalCredit += closingCredit;
    trialBalanceRows.push({
      code: acc.code,
      name: acc.name,
      category: acc.category,
      normalBalance: acc.normalBalance,
      periodDebit: periodDrByAcc.get(acc.code) || 0,
      periodCredit: periodCrByAcc.get(acc.code) || 0,
      closingDebit,
      closingCredit,
      closingSigned: signedDeltaForAccount(acc, cumDr, cumCr),
    });
  }

  const getSignedCum = (code: string): number => {
    const acc = ACCOUNT_MAP[code];
    if (!acc) return 0;
    return signedDeltaForAccount(acc, cumDrByAcc.get(code) || 0, cumCrByAcc.get(code) || 0);
  };

  const getSignedPeriod = (code: string): number => {
    const acc = ACCOUNT_MAP[code];
    if (!acc) return 0;
    return signedDeltaForAccount(acc, periodDrByAcc.get(code) || 0, periodCrByAcc.get(code) || 0);
  };

  // General Ledger rows per account
  const ledgersByAccount: AccountingReport['ledgersByAccount'] = {};
  for (const acc of CHART_OF_ACCOUNTS) {
    const openingBalance = openingSignedByAcc.get(acc.code) || 0;
    let running = openingBalance;
    const rows: LedgerRow[] = [];
    let totalDr = 0;
    let totalCr = 0;
    for (const e of periodJournal) {
      const matching = e.lines.filter((l) => l.accountCode === acc.code);
      if (matching.length === 0) continue;
      const dr = matching.reduce((s, l) => s + l.debit, 0);
      const cr = matching.reduce((s, l) => s + l.credit, 0);
      totalDr += dr;
      totalCr += cr;
      running += signedDeltaForAccount(acc, dr, cr);
      rows.push({
        id: `${e.id}_${acc.code}`,
        date: e.date,
        reference: e.reference,
        description: e.description,
        debit: dr,
        credit: cr,
        runningBalance: running,
        source: e.source,
      });
    }
    ledgersByAccount[acc.code] = {
      account: acc,
      openingBalance,
      rows,
      totalDebit: totalDr,
      totalCredit: totalCr,
      closingBalance: running,
    };
  }

  // 4. Cash Book (combines 1010, 1020, 1030)
  const cashOpeningBalance =
    (openingSignedByAcc.get('1010') || 0) +
    (openingSignedByAcc.get('1020') || 0) +
    (openingSignedByAcc.get('1030') || 0);

  let runningCash = cashOpeningBalance;
  const cashRows: CashBookRow[] = [];
  let cashTotalInflow = 0;
  let cashTotalOutflow = 0;

  for (const e of periodJournal) {
    if (e.source === 'opening') continue;
    for (const l of e.lines) {
      const ch = accountCodeToChannel(l.accountCode);
      if (!ch) continue;
      const inflow = l.debit;
      const outflow = l.credit;
      if (inflow === 0 && outflow === 0) continue;
      cashTotalInflow += inflow;
      cashTotalOutflow += outflow;
      runningCash += inflow - outflow;
      cashRows.push({
        id: `${e.id}_${l.accountCode}_${cashRows.length}`,
        date: e.date,
        reference: e.reference,
        description: e.description,
        channel: ch,
        channelLabel: channelLabel(ch),
        inflow,
        outflow,
        runningBalance: runningCash,
        source: e.source,
      });
    }
  }

  // If opening entry itself fell inside the period, include its cash lines in running cash cleanly
  const openingCashInPeriod = periodJournal
    .filter((e) => e.source === 'opening')
    .reduce((sum, e) => {
      return (
        sum +
        e.lines
          .filter((l) => accountCodeToChannel(l.accountCode) !== null)
          .reduce((s, l) => s + l.debit - l.credit, 0)
      );
    }, 0);

  const effectiveCashOpening = cashOpeningBalance + openingCashInPeriod;
  let correctedRunningCash = effectiveCashOpening;
  for (const row of cashRows) {
    correctedRunningCash += row.inflow - row.outflow;
    row.runningBalance = correctedRunningCash;
  }

  const cash1010 = getSignedCum('1010');
  const bank1020 = getSignedCum('1020');
  const mobileMoney1030 = getSignedCum('1030');
  const totalCash = cash1010 + bank1020 + mobileMoney1030;

  // 5. Income Statement (for period)
  const interestIncome = getSignedPeriod('4010');
  const penaltyIncome = getSignedPeriod('4020');
  const feeIncome = getSignedPeriod('4030');
  const totalIncome = interestIncome + penaltyIncome + feeIncome;

  const salariesExpense = getSignedPeriod('5010');
  const sdlExpense = getSignedPeriod('5020');
  const officeExpense = getSignedPeriod('5100');
  const otherExpense = getSignedPeriod('5200');
  const depreciationExpense = getSignedPeriod('5300');
  const badDebtExpense = getSignedPeriod('5400');
  const totalExpenses =
    salariesExpense +
    sdlExpense +
    officeExpense +
    otherExpense +
    depreciationExpense +
    badDebtExpense;

  const profitBeforeTax = totalIncome - totalExpenses;
  const cit30 = profitBeforeTax > 0 ? Math.round(profitBeforeTax * TRA_CORPORATE_TAX_RATE) : 0;
  const amt1 = totalIncome > 0 ? Math.round(totalIncome * TRA_AMT_RATE) : 0;
  const useAmt = traStore.profile.taxRegime === 'amt_loss_1pct';
  const estimatedTax = useAmt ? Math.max(cit30, amt1) : cit30;
  const taxRegimeLabel = useAmt ? 'AMT 1% / CIT 30%' : 'CIT 30%';
  const netProfitAfterTax = profitBeforeTax - estimatedTax;
  const netMarginPct = totalIncome > 0 ? (netProfitAfterTax / totalIncome) * 100 : 0;

  // 6. Balance Sheet (cumulative up to periodEnd)
  const loansReceivable1200 = getSignedCum('1200');
  const fixedAssets1500 = getSignedCum('1500');
  const accDepreciation1510 = getSignedCum('1510');
  const netFixedAssets = fixedAssets1500 - accDepreciation1510;
  const totalAssets = totalCash + loansReceivable1200 + netFixedAssets;

  const payables2110 = getSignedCum('2110');
  const salariesPayable2120 = getSignedCum('2120');
  const payePayable2210 = getSignedCum('2210');
  const sdlPayable2220 = getSignedCum('2220');
  const otherPayrollPayable2230 = getSignedCum('2230');
  const vatPayable2240 = getSignedCum('2240');
  const borrowings2300 = getSignedCum('2300');
  const totalLiabilities =
    payables2110 +
    salariesPayable2120 +
    payePayable2210 +
    sdlPayable2220 +
    otherPayrollPayable2230 +
    vatPayable2240 +
    borrowings2300;

  const ownerCapital3010 = getSignedCum('3010');
  const retainedEarnings3020 = getSignedCum('3020');
  const drawings3030 = getSignedCum('3030');
  // Cumulative profit from all 4xxx minus all 5xxx up to periodEnd guarantees Assets = Liabilities + Equity
  const cumTotalIncome =
    getSignedCum('4010') + getSignedCum('4020') + getSignedCum('4030');
  const cumTotalExpense =
    getSignedCum('5010') +
    getSignedCum('5020') +
    getSignedCum('5100') +
    getSignedCum('5200') +
    getSignedCum('5300') +
    getSignedCum('5400');
  const currentYearNetProfit = cumTotalIncome - cumTotalExpense;
  const totalEquity = ownerCapital3010 + retainedEarnings3020 + currentYearNetProfit - drawings3030;
  const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;
  const bsDiff = totalAssets - totalLiabilitiesAndEquity;

  // 7. Cash Flow Statement (direct method, strictly reconciled to cash entries in period)
  let interestAndFeesReceived = 0;
  let principalRecovered = 0;
  let loansDisbursed = 0;
  let salariesPaid = 0;
  let expensesPaid = 0;
  let taxesPaid = 0;
  let otherOperatingNet = 0;
  let fixedAssetsNet = 0;
  let capitalAndBorrowingsNet = 0;
  let drawingsPaid = 0;

  for (const e of periodJournal) {
    if (e.source === 'opening') continue;
    const cashDelta = e.lines
      .filter((l) => accountCodeToChannel(l.accountCode) !== null)
      .reduce((s, l) => s + l.debit - l.credit, 0);
    if (cashDelta === 0) continue;

    if (e.source === 'repayment') {
      const pLine = e.lines.find((l) => l.accountCode === '1200');
      const pPortion = pLine ? pLine.credit : 0;
      const nonPrincipal = Math.max(0, cashDelta - pPortion);
      principalRecovered += pPortion;
      interestAndFeesReceived += nonPrincipal;
    } else if (e.source === 'fee_income') {
      interestAndFeesReceived += cashDelta;
    } else if (e.source === 'loan_disbursement') {
      loansDisbursed += Math.abs(cashDelta);
    } else if (e.source === 'payroll') {
      salariesPaid += Math.abs(cashDelta);
    } else if (e.source === 'office_expense' || e.source === 'other_expense') {
      expensesPaid += Math.abs(cashDelta);
    } else if (e.source === 'vat_payment') {
      taxesPaid += Math.abs(cashDelta);
    } else if (e.source === 'capital_injection') {
      capitalAndBorrowingsNet += cashDelta;
    } else if (e.source === 'manual') {
      const hasFixed = e.lines.some((l) => l.accountCode === '1500');
      const hasDrawings = e.lines.some((l) => l.accountCode === '3030');
      const hasCapOrBorrow = e.lines.some(
        (l) => l.accountCode === '3010' || l.accountCode === '2300',
      );
      if (e.cashFlowSection === 'investing' || hasFixed) {
        fixedAssetsNet += cashDelta;
      } else if (hasDrawings) {
        drawingsPaid += Math.abs(cashDelta);
      } else if (e.cashFlowSection === 'financing' || hasCapOrBorrow) {
        capitalAndBorrowingsNet += cashDelta;
      } else {
        otherOperatingNet += cashDelta;
      }
    }
  }

  const netOperating =
    interestAndFeesReceived +
    principalRecovered -
    loansDisbursed -
    salariesPaid -
    expensesPaid -
    taxesPaid +
    otherOperatingNet;
  const netInvesting = fixedAssetsNet;
  const netFinancing = capitalAndBorrowingsNet - drawingsPaid;
  const netCashChange = netOperating + netInvesting + netFinancing;
  const closingCash = effectiveCashOpening + netCashChange;

  // 8. Loan Aging & Provisioning Sheet
  const agingRefDate = periodEnd || todayISO();
  const bucketDefs: {
    key: LoanAgingRow['bucket'];
    label: string;
    provisionRatePct: number;
  }[] = [
    { key: 'current', label: 'Haijachelewa (Current)', provisionRatePct: 1 },
    { key: '1_30', label: 'Siku 1 - 30', provisionRatePct: 5 },
    { key: '31_60', label: 'Siku 31 - 60', provisionRatePct: 25 },
    { key: '61_90', label: 'Siku 61 - 90', provisionRatePct: 50 },
    { key: 'over_90', label: 'Zaidi ya Siku 90 (NPL)', provisionRatePct: 100 },
  ];

  const agingRows: LoanAgingRow[] = [];
  for (const loan of loans) {
    if (loan.status === 'completed') continue;
    const totalOut = getLoanRemainingBalance(loan);
    const principalOut = Math.max(
      0,
      Math.round((loan.principal || 0) - (loan.totalPaidPrincipal || 0)),
    );
    if (totalOut <= 0 && principalOut <= 0) continue;

    // Determine earliest unpaid overdue installment date
    const insts = getLoanInstallmentsWithStatus(loan);
    const overdueInsts = insts.filter((i) => i.dueDate < agingRefDate && i.remainingAmount > 0);
    let daysOverdue = 0;
    if (overdueInsts.length > 0) {
      daysOverdue = diffDaysBetween(overdueInsts[0].dueDate, agingRefDate);
    } else if (loan.endDate && loan.endDate < agingRefDate && getLoanPaidTotal(loan) < loan.totalDue) {
      daysOverdue = diffDaysBetween(loan.endDate, agingRefDate);
    }

    let bucketDef = bucketDefs[0];
    if (daysOverdue > 90) bucketDef = bucketDefs[4];
    else if (daysOverdue >= 61) bucketDef = bucketDefs[3];
    else if (daysOverdue >= 31) bucketDef = bucketDefs[2];
    else if (daysOverdue >= 1) bucketDef = bucketDefs[1];

    const cust = customerMap.get(loan.customerId);
    const provisionAmount = Math.round((principalOut * bucketDef.provisionRatePct) / 100);
    agingRows.push({
      loanId: loan.id,
      customerName: cust?.fullName || loanMap.get(loan.id)?.customerId || 'Mteja',
      customerPhone: cust?.phone || '-',
      loanTypeName: loan.loanTypeName || '-',
      startDate: loan.startDate || '-',
      endDate: loan.endDate || '-',
      principal: loan.principal || 0,
      principalOutstanding: principalOut,
      totalOutstanding: totalOut,
      daysOverdue,
      bucket: bucketDef.key,
      bucketLabel: bucketDef.label,
      provisionRatePct: bucketDef.provisionRatePct,
      provisionAmount,
    });
  }

  agingRows.sort((a, b) => b.daysOverdue - a.daysOverdue || b.principalOutstanding - a.principalOutstanding);

  const buckets = bucketDefs.map((b) => {
    const matched = agingRows.filter((r) => r.bucket === b.key);
    return {
      ...b,
      count: matched.length,
      principalOutstanding: matched.reduce((s, r) => s + r.principalOutstanding, 0),
      totalOutstanding: matched.reduce((s, r) => s + r.totalOutstanding, 0),
      provisionAmount: matched.reduce((s, r) => s + r.provisionAmount, 0),
    };
  });

  const totalPrincipalOutstanding = agingRows.reduce((s, r) => s + r.principalOutstanding, 0);
  const totalBalanceOutstanding = agingRows.reduce((s, r) => s + r.totalOutstanding, 0);
  const totalProvision = agingRows.reduce((s, r) => s + r.provisionAmount, 0);
  const par30Sum = agingRows
    .filter((r) => r.daysOverdue > 30)
    .reduce((s, r) => s + r.principalOutstanding, 0);
  const par30Pct = totalPrincipalOutstanding > 0 ? (par30Sum / totalPrincipalOutstanding) * 100 : 0;

  return {
    periodStart,
    periodEnd,
    periodLabel,
    periodJournal,
    periodJournalTotalDebit,
    periodJournalTotalCredit,
    periodJournalBalanced: periodJournalTotalDebit === periodJournalTotalCredit,
    openingAutoOffset,
    cashOpeningBalance: effectiveCashOpening,
    cashRows,
    cashTotalInflow,
    cashTotalOutflow,
    cashClosingBalance: correctedRunningCash,
    cashByChannel: {
      cash: cash1010,
      bank: bank1020,
      mobile_money: mobileMoney1030,
      total: totalCash,
    },
    trialBalanceRows,
    trialTotalDebit,
    trialTotalCredit,
    trialBalanced: trialTotalDebit === trialTotalCredit,
    ledgersByAccount,
    incomeStatement: {
      interestIncome,
      penaltyIncome,
      feeIncome,
      totalIncome,
      salariesExpense,
      sdlExpense,
      officeExpense,
      otherExpense,
      depreciationExpense,
      badDebtExpense,
      totalExpenses,
      officeExpenseBreakdown: Array.from(officeExpByCat.entries())
        .map(([category, amount]) => ({ category, amount }))
        .sort((a, b) => b.amount - a.amount),
      otherExpenseBreakdown: Array.from(otherExpByCat.entries())
        .map(([category, amount]) => ({ category, amount }))
        .sort((a, b) => b.amount - a.amount),
      profitBeforeTax,
      estimatedTax,
      taxRegimeLabel,
      netProfitAfterTax,
      netMarginPct,
    },
    balanceSheet: {
      cash1010,
      bank1020,
      mobileMoney1030,
      totalCash,
      loansReceivable1200,
      fixedAssets1500,
      accDepreciation1510,
      netFixedAssets,
      totalAssets,
      payables2110,
      salariesPayable2120,
      payePayable2210,
      sdlPayable2220,
      otherPayrollPayable2230,
      vatPayable2240,
      borrowings2300,
      totalLiabilities,
      ownerCapital3010,
      retainedEarnings3020,
      drawings3030,
      currentYearNetProfit,
      totalEquity,
      totalLiabilitiesAndEquity,
      difference: bsDiff,
      balanced: bsDiff === 0,
    },
    cashFlow: {
      openingCash: effectiveCashOpening,
      interestAndFeesReceived,
      principalRecovered,
      loansDisbursed,
      salariesPaid,
      expensesPaid,
      taxesPaid,
      otherOperatingNet,
      netOperating,
      fixedAssetsNet,
      netInvesting,
      capitalAndBorrowingsNet,
      drawingsPaid,
      netFinancing,
      netCashChange,
      closingCash,
      reconciledToCashBook: closingCash === correctedRunningCash && closingCash === totalCash,
    },
    loanAging: {
      rows: agingRows,
      buckets,
      totalPrincipalOutstanding,
      totalBalanceOutstanding,
      totalProvision,
      par30Pct,
    },
  };
}
