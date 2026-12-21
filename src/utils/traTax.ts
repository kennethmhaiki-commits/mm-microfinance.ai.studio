import { CompanySettings, Loan, Repayment } from '../types';
import { formatTZS, getPaymentMethodLabel, isDateInRange, todayISO } from './finance';

export type TraPeriodMode = 'month' | 'quarter' | 'year' | 'custom';
export type TraTaxRegime = 'corporate_30' | 'amt_loss_1pct';
export type TraReturnType =
  | 'combined_summary'
  | 'cit_provisional'
  | 'cit_final'
  | 'paye_sdl'
  | 'wht'
  | 'vat';
export type TraFilingStatus = 'draft' | 'filed' | 'paid';

export type TraWhtCategory =
  | 'rent_10'
  | 'service_resident_5'
  | 'service_nonresident_15'
  | 'dividend_10'
  | 'interest_10'
  | 'digital_creator_5'
  | 'royalty_15';

export interface TraTaxProfile {
  tin: string;
  vrn: string;
  vatRegistered: boolean;
  sdlApplicable: boolean;
  taxRegime: TraTaxRegime;
  financialYearEndMonth: number; // 1..12 (default 12 = December)
  taxOfficeRegion: string;
  preparerName: string;
  cpaNumber: string;
}

export type TraExpenseGroup = 'office' | 'other';
export type TraPaymentStatus = 'paid' | 'pending';
export type TraPaymentMethod = 'cash' | 'bank' | 'mobile_money';

export const TRA_STORE_UPDATED_EVENT = 'mm-tra-store-updated';

export interface TraExpenseItem {
  id: string;
  date: string; // YYYY-MM-DD
  category: string;
  description: string;
  receiptRef: string;
  amount: number;
  allowable: boolean;
  group?: TraExpenseGroup;
  paymentStatus?: TraPaymentStatus;
  paymentMethod?: TraPaymentMethod;
  paymentRef?: string;
  paidDate?: string;
}

export interface TraPayrollEmployee {
  id: string;
  periodMonth: string; // YYYY-MM
  employeeName: string;
  tinOrId: string;
  grossSalary: number;
  secondaryEmployment: boolean;
  roleTitle?: string;
  allowances?: number;
  otherDeductions?: number;
  paymentStatus?: TraPaymentStatus;
  paymentMethod?: TraPaymentMethod;
  paymentRef?: string;
  paidDate?: string;
}

export interface TraVatPayment {
  id: string;
  periodMonth: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  description: string;
  amount: number;
  controlNumber: string;
  paymentMethod: TraPaymentMethod;
  paymentStatus: TraPaymentStatus;
  notes: string;
}

export interface TraWhtEntry {
  id: string;
  date: string; // YYYY-MM-DD
  payeeName: string;
  payeeTin: string;
  category: TraWhtCategory;
  grossAmount: number;
  notes: string;
}

export interface TraVatAdjustment {
  periodKey: string; // YYYY-MM
  taxableFeeIncome: number; // Non-exempt fee-based services
  inputVatClaimable: number; // Allowable input VAT on taxable supplies
}

export interface TraFilingRecord {
  id: string;
  returnType: TraReturnType;
  periodLabel: string;
  dueDate: string;
  amountDue: number;
  status: TraFilingStatus;
  controlNumber: string;
  filedDate: string;
  notes: string;
  createdAt: string;
}

export interface TraStoreState {
  profile: TraTaxProfile;
  expenses: TraExpenseItem[];
  payroll: TraPayrollEmployee[];
  whtEntries: TraWhtEntry[];
  vatAdjustments: Record<string, TraVatAdjustment>;
  vatPayments: TraVatPayment[];
  filings: TraFilingRecord[];
}

export const OFFICE_EXPENSE_CATEGORIES = [
  'Kodi ya Pango la Ofisi',
  'Umeme, Maji & Usafi',
  'Mawasiliano, Internet & SMS API',
  'Vifaa vya Ofisi & Uchapishaji',
  'Ukarabati & Matengenezo',
  'Bima & Leseni za Biashara',
];

export const OTHER_EXPENSE_CATEGORIES = [
  'Usafiri & Ufuatiliaji wa Mikopo',
  'Ada za Benki & Mifumo ya Malipo',
  'Ushauri wa Kisheria & Uhasibu',
  'Matangazo & Masoko',
  'Posho & Ustawi wa Wafanyakazi',
  'Gharama Zingine za Uendeshaji',
];

export const TRA_EXPENSE_CATEGORIES = [
  'Mishahara & Posho za Wafanyakazi',
  ...OFFICE_EXPENSE_CATEGORIES,
  ...OTHER_EXPENSE_CATEGORIES,
];

export function classifyExpenseGroup(item: TraExpenseItem): TraExpenseGroup {
  if (item.group === 'office' || item.group === 'other') return item.group;
  if (OFFICE_EXPENSE_CATEGORIES.includes(item.category)) return 'office';
  return 'other';
}

export const TRA_WHT_CATEGORY_META: Record<
  TraWhtCategory,
  { label: string; ratePct: number; description: string }
> = {
  rent_10: {
    label: 'Pango la Majengo / Ardhi (10%)',
    ratePct: 10,
    description: 'Kodi ya zuio kwa malipo ya pango la ofisi/nyumba.',
  },
  service_resident_5: {
    label: 'Huduma za Kitaalamu - Mkazi (5%)',
    ratePct: 5,
    description: 'Ada za ushauri, uhasibu, IT au ufundi kwa mkazi wa Tanzania.',
  },
  service_nonresident_15: {
    label: 'Huduma za Kitaalamu - Nje (15%)',
    ratePct: 15,
    description: 'Malipo ya huduma kwa mtoa huduma asiye mkazi wa Tanzania.',
  },
  dividend_10: {
    label: 'Gawio / Dividends (10%)',
    ratePct: 10,
    description: 'Gawio kwa wanahisa wa kampuni isiyoorodheshwa DSE.',
  },
  interest_10: {
    label: 'Riba Inayolipwa (10%)',
    ratePct: 10,
    description: 'Riba inayolipwa kwa wakopeshaji au wawekezaji.',
  },
  digital_creator_5: {
    label: 'Maudhui ya Kidijitali (5%)',
    ratePct: 5,
    description: 'Malipo kwa watengeneza maudhui ya kidijitali wakazi.',
  },
  royalty_15: {
    label: 'Mirabaha / Royalties (15%)',
    ratePct: 15,
    description: 'Malipo ya hakimiliki au matumizi ya programu/brand.',
  },
};

export const TRA_RETURN_TYPE_LABELS: Record<TraReturnType, string> = {
  combined_summary: 'Ripoti Jumuishi ya TRA',
  cit_provisional: 'Kodi ya Makampuni (Provisional CIT)',
  cit_final: 'Return ya Mwisho ya CIT (Mwaka)',
  paye_sdl: 'PAYE & SDL (Mishahara)',
  wht: 'Kodi ya Zuio (WHT)',
  vat: 'VAT (Kodi ya Ongezeko la Thamani)',
};

export const TRA_FILING_STATUS_LABELS: Record<TraFilingStatus, string> = {
  draft: 'Rasimu',
  filed: 'Imewasilishwa TRA',
  paid: 'Imelipwa',
};

export const TRA_CORPORATE_TAX_RATE = 0.3; // 30% standard resident corporate tax
export const TRA_AMT_RATE = 0.01; // 1% Alternative Minimum Tax (effective July 2025)
export const TRA_SDL_RATE = 0.035; // 3.5% Skills Development Levy (10+ employees)
export const TRA_VAT_RATE = 0.18; // 18% Standard VAT

/**
 * Tanzania Mainland Monthly PAYE Brackets (2025/2026)
 * 0 - 270,000 => 0%
 * 270,001 - 520,000 => 8% of excess over 270,000
 * 520,001 - 760,000 => 20,000 + 20% of excess over 520,000
 * 760,001 - 1,000,000 => 68,000 + 25% of excess over 760,000
 * > 1,000,000 => 128,000 + 30% of excess over 1,000,000
 * Secondary employment => flat 30%
 */
export function calculateMonthlyPaye(
  grossMonthlySalary: number,
  secondaryEmployment = false,
): number {
  const income = Math.max(0, Math.round(Number(grossMonthlySalary) || 0));
  if (income <= 0) return 0;
  if (secondaryEmployment) {
    return Math.round(income * 0.3);
  }
  if (income <= 270_000) return 0;
  if (income <= 520_000) return Math.round((income - 270_000) * 0.08);
  if (income <= 760_000) return Math.round(20_000 + (income - 520_000) * 0.2);
  if (income <= 1_000_000) return Math.round(68_000 + (income - 760_000) * 0.25);
  return Math.round(128_000 + (income - 1_000_000) * 0.3);
}

export function calculateWhtAmount(grossAmount: number, category: TraWhtCategory): number {
  const rate = TRA_WHT_CATEGORY_META[category]?.ratePct || 0;
  return Math.round((Math.max(0, Number(grossAmount) || 0) * rate) / 100);
}

export interface TraPeriodBounds {
  start: string;
  end: string;
  label: string;
  shortCode: string;
  nextPayeSdlWhtDueDate: string;
  nextVatDueDate: string;
  citReturnDueDate: string;
}

const MONTH_NAMES_SW = [
  'Januari',
  'Februari',
  'Machi',
  'Aprili',
  'Mei',
  'Juni',
  'Julai',
  'Agosti',
  'Septemba',
  'Oktoba',
  'Novemba',
  'Desemba',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getLastDayOfMonth(year: number, month1To12: number): number {
  return new Date(year, month1To12, 0).getDate();
}

function addMonthsYM(year: number, month1To12: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month1To12 - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

export function getTraPeriodBounds(params: {
  mode: TraPeriodMode;
  month: string; // YYYY-MM
  year: number;
  quarter: 1 | 2 | 3 | 4;
  customStart: string;
  customEnd: string;
  financialYearEndMonth?: number;
}): TraPeriodBounds {
  const fyEnd = Math.min(12, Math.max(1, params.financialYearEndMonth || 12));

  if (params.mode === 'month') {
    const [yStr, mStr] = (params.month || todayISO().slice(0, 7)).split('-');
    const y = Number(yStr) || new Date().getFullYear();
    const m = Math.min(12, Math.max(1, Number(mStr) || 1));
    const start = `${y}-${pad2(m)}-01`;
    const end = `${y}-${pad2(m)}-${pad2(getLastDayOfMonth(y, m))}`;
    const next = addMonthsYM(y, m, 1);
    const fyClose = addMonthsYM(y, fyEnd, 6);
    return {
      start,
      end,
      label: `${MONTH_NAMES_SW[m - 1]} ${y}`,
      shortCode: `${y}-${pad2(m)}`,
      nextPayeSdlWhtDueDate: `${next.year}-${pad2(next.month)}-07`,
      nextVatDueDate: `${next.year}-${pad2(next.month)}-20`,
      citReturnDueDate: `${fyClose.year}-${pad2(fyClose.month)}-${pad2(getLastDayOfMonth(fyClose.year, fyClose.month))}`,
    };
  }

  if (params.mode === 'quarter') {
    const y = Number(params.year) || new Date().getFullYear();
    const startMonth = (params.quarter - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    const start = `${y}-${pad2(startMonth)}-01`;
    const end = `${y}-${pad2(endMonth)}-${pad2(getLastDayOfMonth(y, endMonth))}`;
    const next = addMonthsYM(y, endMonth, 1);
    return {
      start,
      end,
      label: `Robo ya ${params.quarter} (Q${params.quarter}) · ${y}`,
      shortCode: `${y}-Q${params.quarter}`,
      nextPayeSdlWhtDueDate: `${next.year}-${pad2(next.month)}-07`,
      nextVatDueDate: `${next.year}-${pad2(next.month)}-20`,
      citReturnDueDate: end, // Quarterly instalment due end of quarter
    };
  }

  if (params.mode === 'year') {
    const y = Number(params.year) || new Date().getFullYear();
    const start = `${y}-01-01`;
    const end = `${y}-12-31`;
    const next = addMonthsYM(y, 12, 1);
    const fyClose = addMonthsYM(y, fyEnd, 6);
    return {
      start,
      end,
      label: `Mwaka wa Fedha ${y}`,
      shortCode: `${y}`,
      nextPayeSdlWhtDueDate: `${next.year}-${pad2(next.month)}-07`,
      nextVatDueDate: `${next.year}-${pad2(next.month)}-20`,
      citReturnDueDate: `${fyClose.year}-${pad2(fyClose.month)}-${pad2(getLastDayOfMonth(fyClose.year, fyClose.month))}`,
    };
  }

  const start = params.customStart || `${new Date().getFullYear()}-01-01`;
  const end = params.customEnd || todayISO();
  const [ey, em] = end.split('-').map(Number);
  const next = addMonthsYM(ey || new Date().getFullYear(), em || 1, 1);
  const fyClose = addMonthsYM(ey || new Date().getFullYear(), fyEnd, 6);
  return {
    start: start <= end ? start : end,
    end: start <= end ? end : start,
    label: `${start <= end ? start : end} hadi ${start <= end ? end : start}`,
    shortCode: `${start}_${end}`,
    nextPayeSdlWhtDueDate: `${next.year}-${pad2(next.month)}-07`,
    nextVatDueDate: `${next.year}-${pad2(next.month)}-20`,
    citReturnDueDate: `${fyClose.year}-${pad2(fyClose.month)}-${pad2(getLastDayOfMonth(fyClose.year, fyClose.month))}`,
  };
}

export interface TraTaxComputation {
  period: TraPeriodBounds;
  repaymentsCount: number;
  loansDisbursedCount: number;
  totalDisbursedPrincipal: number;
  principalRecovered: number; // Excluded from taxable income
  interestEarned: number;
  penaltyEarned: number;
  taxableFeeIncome: number; // Optional non-exempt fee income
  grossTaxableRevenue: number; // Interest + Penalty + Taxable Fee Income
  grossTotalCashIn: number; // Principal + Interest + Penalty + Fees
  channelTotals: { method: string; count: number; interestAndPenalty: number; total: number }[];
  totalExpensesAll: number;
  allowableExpenses: number;
  nonAllowableExpenses: number;
  grossPayrollSalaries: number;
  payeTotal: number;
  sdlTotal: number;
  employerPayrollCost: number; // Gross Salaries + SDL (if applicable)
  totalDeductibleExpenses: number; // Allowable expenses + Payroll (when not duplicated — shown transparently)
  includePayrollAsExpense: boolean;
  netTaxableProfit: number;
  corporateTax30: number;
  amtTax1Pct: number;
  estimatedIncomeTaxDue: number;
  quarterlyInstalmentEstimate: number;
  whtTotal: number;
  whtByCategory: { category: TraWhtCategory; label: string; count: number; gross: number; tax: number }[];
  outputVat: number;
  inputVatClaimable: number;
  netVatPayable: number;
  totalMonthlyStatutoryDue: number; // PAYE + SDL + WHT + Net VAT
  filteredExpenses: TraExpenseItem[];
  filteredPayroll: TraPayrollEmployee[];
  filteredWht: TraWhtEntry[];
}

export function computeTraReport(params: {
  repayments: Repayment[];
  loans: Loan[];
  state: TraStoreState;
  period: TraPeriodBounds;
  includePayrollInDeductions?: boolean;
}): TraTaxComputation {
  const { repayments, loans, state, period } = params;
  const includePayrollAsExpense = params.includePayrollInDeductions !== false;

  const periodRepayments = repayments.filter((r) =>
    isDateInRange(r.paymentDate || todayISO(), period.start, period.end),
  );
  const periodLoans = loans.filter((l) =>
    isDateInRange(l.startDate || todayISO(), period.start, period.end),
  );

  const principalRecovered = Math.round(
    periodRepayments.reduce((s, r) => s + (r.principalPortion || 0), 0),
  );
  const interestEarned = Math.round(
    periodRepayments.reduce((s, r) => s + (r.interestPortion || 0), 0),
  );
  const penaltyEarned = Math.round(
    periodRepayments.reduce((s, r) => s + (r.penaltyPortion || 0), 0),
  );
  const totalDisbursedPrincipal = Math.round(
    periodLoans.reduce((s, l) => s + (l.principal || 0), 0),
  );

  const channelMap = new Map<string, { method: string; count: number; interestAndPenalty: number; total: number }>();
  for (const r of periodRepayments) {
    const label = getPaymentMethodLabel(r.paymentMethod);
    const cur = channelMap.get(label) || { method: label, count: 0, interestAndPenalty: 0, total: 0 };
    cur.count += 1;
    cur.interestAndPenalty += Math.round((r.interestPortion || 0) + (r.penaltyPortion || 0));
    cur.total += Math.round(r.amount || 0);
    channelMap.set(label, cur);
  }
  const channelTotals = Array.from(channelMap.values()).sort((a, b) => b.total - a.total);

  // Expenses in period
  const filteredExpenses = state.expenses.filter((e) =>
    isDateInRange(e.date, period.start, period.end),
  );
  const allowableExpenses = Math.round(
    filteredExpenses.filter((e) => e.allowable).reduce((s, e) => s + (e.amount || 0), 0),
  );
  const nonAllowableExpenses = Math.round(
    filteredExpenses.filter((e) => !e.allowable).reduce((s, e) => s + (e.amount || 0), 0),
  );
  const totalExpensesAll = allowableExpenses + nonAllowableExpenses;

  // Payroll in period (match YYYY-MM inside [start, end])
  const startYM = period.start.slice(0, 7);
  const endYM = period.end.slice(0, 7);
  const filteredPayroll = state.payroll.filter(
    (p) => p.periodMonth >= startYM && p.periodMonth <= endYM,
  );
  const grossPayrollSalaries = Math.round(
    filteredPayroll.reduce((s, p) => s + (p.grossSalary || 0), 0),
  );
  const payeTotal = Math.round(
    filteredPayroll.reduce((s, p) => s + calculateMonthlyPaye(p.grossSalary, p.secondaryEmployment), 0),
  );
  const sdlTotal = state.profile.sdlApplicable
    ? Math.round(grossPayrollSalaries * TRA_SDL_RATE)
    : 0;
  const employerPayrollCost = grossPayrollSalaries + sdlTotal;

  // WHT in period
  const filteredWht = state.whtEntries.filter((w) =>
    isDateInRange(w.date, period.start, period.end),
  );
  const whtMap = new Map<TraWhtCategory, { category: TraWhtCategory; label: string; count: number; gross: number; tax: number }>();
  for (const entry of filteredWht) {
    const meta = TRA_WHT_CATEGORY_META[entry.category];
    const tax = calculateWhtAmount(entry.grossAmount, entry.category);
    const cur = whtMap.get(entry.category) || {
      category: entry.category,
      label: meta?.label || entry.category,
      count: 0,
      gross: 0,
      tax: 0,
    };
    cur.count += 1;
    cur.gross += Math.round(entry.grossAmount || 0);
    cur.tax += tax;
    whtMap.set(entry.category, cur);
  }
  const whtByCategory = Array.from(whtMap.values()).sort((a, b) => b.tax - a.tax);
  const whtTotal = whtByCategory.reduce((s, x) => s + x.tax, 0);

  // VAT adjustments inside [startYM, endYM]
  let taxableFeeIncome = 0;
  let inputVatClaimable = 0;
  for (const [ym, adj] of Object.entries(state.vatAdjustments)) {
    if (ym >= startYM && ym <= endYM) {
      taxableFeeIncome += Math.round(adj.taxableFeeIncome || 0);
      inputVatClaimable += Math.round(adj.inputVatClaimable || 0);
    }
  }
  const outputVat = state.profile.vatRegistered
    ? Math.round(taxableFeeIncome * TRA_VAT_RATE)
    : 0;
  const netVatPayable = state.profile.vatRegistered
    ? Math.max(0, outputVat - inputVatClaimable)
    : 0;

  const grossTaxableRevenue = interestEarned + penaltyEarned + taxableFeeIncome;
  const grossTotalCashIn = principalRecovered + interestEarned + penaltyEarned + taxableFeeIncome;

  const totalDeductibleExpenses =
    allowableExpenses + (includePayrollAsExpense ? employerPayrollCost : 0);
  const netTaxableProfit = grossTaxableRevenue - totalDeductibleExpenses;

  const corporateTax30 =
    netTaxableProfit > 0 ? Math.round(netTaxableProfit * TRA_CORPORATE_TAX_RATE) : 0;
  const amtTax1Pct = Math.round(grossTaxableRevenue * TRA_AMT_RATE);
  const estimatedIncomeTaxDue =
    state.profile.taxRegime === 'amt_loss_1pct'
      ? Math.max(corporateTax30, amtTax1Pct)
      : corporateTax30;
  const quarterlyInstalmentEstimate = Math.round(estimatedIncomeTaxDue / 4);

  const totalMonthlyStatutoryDue = payeTotal + sdlTotal + whtTotal + netVatPayable;

  return {
    period,
    repaymentsCount: periodRepayments.length,
    loansDisbursedCount: periodLoans.length,
    totalDisbursedPrincipal,
    principalRecovered,
    interestEarned,
    penaltyEarned,
    taxableFeeIncome,
    grossTaxableRevenue,
    grossTotalCashIn,
    channelTotals,
    totalExpensesAll,
    allowableExpenses,
    nonAllowableExpenses,
    grossPayrollSalaries,
    payeTotal,
    sdlTotal,
    employerPayrollCost,
    totalDeductibleExpenses,
    includePayrollAsExpense,
    netTaxableProfit,
    corporateTax30,
    amtTax1Pct,
    estimatedIncomeTaxDue,
    quarterlyInstalmentEstimate,
    whtTotal,
    whtByCategory,
    outputVat,
    inputVatClaimable,
    netVatPayable,
    totalMonthlyStatutoryDue,
    filteredExpenses,
    filteredPayroll,
    filteredWht,
  };
}

const TRA_STORAGE_KEY = 'mm_tra_returns_store_v1';

export function getDefaultTraStore(company: CompanySettings): TraStoreState {
  const region = [company.district, company.region].filter(Boolean).join(' - ') || 'TANDAHIMBA - MTWARA';
  return {
    profile: {
      tin: '',
      vrn: '',
      vatRegistered: false,
      sdlApplicable: false,
      taxRegime: 'corporate_30',
      financialYearEndMonth: 12,
      taxOfficeRegion: region,
      preparerName: company.lenderName || '',
      cpaNumber: '',
    },
    expenses: [],
    payroll: [],
    whtEntries: [],
    vatAdjustments: {},
    vatPayments: [],
    filings: [],
  };
}

export function loadTraStore(company: CompanySettings): TraStoreState {
  const fallback = getDefaultTraStore(company);
  try {
    const raw = localStorage.getItem(TRA_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<TraStoreState>;
    return {
      profile: {
        ...fallback.profile,
        ...(parsed.profile || {}),
      },
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      payroll: Array.isArray(parsed.payroll) ? parsed.payroll : [],
      whtEntries: Array.isArray(parsed.whtEntries) ? parsed.whtEntries : [],
      vatAdjustments:
        parsed.vatAdjustments && typeof parsed.vatAdjustments === 'object'
          ? parsed.vatAdjustments
          : {},
      vatPayments: Array.isArray(parsed.vatPayments) ? parsed.vatPayments : [],
      filings: Array.isArray(parsed.filings) ? parsed.filings : [],
    };
  } catch {
    return fallback;
  }
}

export function saveTraStore(state: TraStoreState): void {
  try {
    localStorage.setItem(TRA_STORAGE_KEY, JSON.stringify(state));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(TRA_STORE_UPDATED_EVENT));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function downloadTraCsvReport(
  company: CompanySettings,
  profile: TraTaxProfile,
  comp: TraTaxComputation,
): void {
  const rows: string[][] = [
    ['RIPOTI NA RETURN YA TRA (TANZANIA REVENUE AUTHORITY)'],
    ['Kampuni', company.companyName || 'MM-MICROFINANCE'],
    ['TIN', profile.tin || '-'],
    ['VRN', profile.vrn || 'Haijasajiliwa VAT'],
    ['Ofisi/Mkoa wa Kodi', profile.taxOfficeRegion || '-'],
    ['Kipindi cha Ripoti', `${comp.period.label} (${comp.period.start} hadi ${comp.period.end})`],
    [],
    ['1. MUHTASARI WA MAPATO NA KODI YA MAPATO (CIT)', 'KIASI (TZS)'],
    ['Riba Iliyopokelewa (Interest - Inatozwa Kodi)', String(comp.interestEarned)],
    ['Adhabu Zilizopokelewa (Penalties - Inatozwa Kodi)', String(comp.penaltyEarned)],
    ['Ada Zingine Zinazotozwa Kodi/VAT', String(comp.taxableFeeIncome)],
    ['JUMLA YA MAPATO YANAYOTOZWA KODI', String(comp.grossTaxableRevenue)],
    ['Mtaji Uliorudishwa (Principal - HAITOZWI KODI)', String(comp.principalRecovered)],
    ['Jumla ya Gharama Zinazokubalika (Allowable Expenses)', String(comp.allowableExpenses)],
    ['Gharama ya Mishahara & SDL (Ikiunganishwa)', String(comp.includePayrollAsExpense ? comp.employerPayrollCost : 0)],
    ['FAIDA / HASARA KABLA YA KODI (Net Taxable Profit)', String(comp.netTaxableProfit)],
    ['Kodi ya Makampuni (CIT 30%)', String(comp.corporateTax30)],
    ['Alternative Minimum Tax (AMT 1% ya Mapato)', String(comp.amtTax1Pct)],
    ['KADIRIO LA KODI YA MAPATO INAYODAIWA', String(comp.estimatedIncomeTaxDue)],
    [],
    ['2. KODI ZA KILA MWEZI (STATUTORY)', 'KIASI (TZS)'],
    ['PAYE (Tarehe 7 mwezi unaofuata)', String(comp.payeTotal)],
    ['SDL 3.5% (Tarehe 7 mwezi unaofuata)', String(comp.sdlTotal)],
    ['WHT - Kodi ya Zuio (Tarehe 7 mwezi unaofuata)', String(comp.whtTotal)],
    ['VAT Halisi (Tarehe 20 mwezi unaofuata)', String(comp.netVatPayable)],
    ['JUMLA YA MALIPO YA KILA MWEZI', String(comp.totalMonthlyStatutoryDue)],
  ];

  if (comp.filteredExpenses.length > 0) {
    rows.push([]);
    rows.push(['3. ORODHA YA GHARAMA ZA UENDESHAJI']);
    rows.push(['Tarehe', 'Aina ya Gharama', 'Maelezo', 'Risiti/EFD', 'Inakubalika TRA', 'Kiasi (TZS)']);
    for (const e of comp.filteredExpenses) {
      rows.push([
        e.date,
        e.category,
        e.description,
        e.receiptRef || '-',
        e.allowable ? 'Ndio' : 'Hapana',
        String(e.amount),
      ]);
    }
  }

  if (comp.filteredPayroll.length > 0) {
    rows.push([]);
    rows.push(['4. ORODHA YA MISHAHARA (PAYE & SDL)']);
    rows.push(['Mwezi', 'Jina la Mfanyakazi', 'TIN / NIDA', 'Mshahara Ghafi (TZS)', 'Ajira ya Pili', 'PAYE (TZS)', 'SDL 3.5% (TZS)']);
    for (const p of comp.filteredPayroll) {
      const paye = calculateMonthlyPaye(p.grossSalary, p.secondaryEmployment);
      const sdl = profile.sdlApplicable ? Math.round(p.grossSalary * TRA_SDL_RATE) : 0;
      rows.push([
        p.periodMonth,
        p.employeeName,
        p.tinOrId || '-',
        String(p.grossSalary),
        p.secondaryEmployment ? 'Ndio' : 'Hapana',
        String(paye),
        String(sdl),
      ]);
    }
  }

  if (comp.filteredWht.length > 0) {
    rows.push([]);
    rows.push(['5. ORODHA YA KODI YA ZUIO (WHT)']);
    rows.push(['Tarehe', 'Mlipwaji', 'TIN ya Mlipwaji', 'Aina ya Malipo', 'Kiasi Ghafi (TZS)', 'Kiwango %', 'WHT (TZS)']);
    for (const w of comp.filteredWht) {
      const meta = TRA_WHT_CATEGORY_META[w.category];
      rows.push([
        w.date,
        w.payeeName,
        w.payeeTin || '-',
        meta?.label || w.category,
        String(w.grossAmount),
        String(meta?.ratePct || 0),
        String(calculateWhtAmount(w.grossAmount, w.category)),
      ]);
    }
  }

  const csvBody = '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (company.companyName || 'MM-MICROFINANCE').replace(/[^a-zA-Z0-9_-]/g, '_');
  a.href = url;
  a.download = `TRA_Return_${safeName}_${comp.period.shortCode}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface ExpensesPnlExportSummary {
  periodLabel: string;
  start: string;
  end: string;
  interestEarned: number;
  penaltyEarned: number;
  taxableFeeIncome: number;
  totalOperatingIncome: number;
  principalRecovered: number;
  payrollGross: number;
  payrollPaye: number;
  payrollSdl: number;
  payrollTotalCost: number;
  payrollPaidOut: number;
  officeExpensesTotal: number;
  otherExpensesTotal: number;
  vatPaymentsTotal: number;
  totalOutflows: number;
  netProfit: number;
  pendingTotal: number;
  payrollItems: TraPayrollEmployee[];
  officeItems: TraExpenseItem[];
  otherItems: TraExpenseItem[];
  vatPaymentItems: TraVatPayment[];
  sdlApplicable: boolean;
}

export function downloadExpensesPnlCsv(
  company: CompanySettings,
  summary: ExpensesPnlExportSummary,
): void {
  const rows: string[][] = [
    ['TAARIFA YA MAPATO, MISHAHARA, MATUMIZI YA OFISI & VAT'],
    ['Kampuni', company.companyName || 'MM-MICROFINANCE'],
    ['Kipindi', `${summary.periodLabel} (${summary.start} hadi ${summary.end})`],
    [],
    ['1. MUHTASARI WA MAPATO & MATUMIZI (P&L)', 'KIASI (TZS)'],
    ['Mapato ya Riba (Interest Earned)', String(summary.interestEarned)],
    ['Mapato ya Adhabu (Penalties)', String(summary.penaltyEarned)],
    ['Ada Zingine za Huduma', String(summary.taxableFeeIncome)],
    ['JUMLA YA MAPATO YA UENDESHAJI', String(summary.totalOperatingIncome)],
    ['Rejesho la Mtaji (Cash Flow pekee)', String(summary.principalRecovered)],
    ['Mishahara Ghafi + SDL', String(summary.payrollTotalCost)],
    ['Matumizi ya Ofisi', String(summary.officeExpensesTotal)],
    ['Malipo ya VAT (TRA)', String(summary.vatPaymentsTotal)],
    ['Matumizi Mengine', String(summary.otherExpensesTotal)],
    ['JUMLA YA MATUMIZI YOTE', String(summary.totalOutflows)],
    ['FAIDA / (HASARA) HALISI', String(summary.netProfit)],
    ['Malipo Yanayosubiri (Pending)', String(summary.pendingTotal)],
  ];

  if (summary.payrollItems.length > 0) {
    rows.push([]);
    rows.push(['2. MISHAHARA YA WAFANYAKAZI']);
    rows.push(['Mwezi', 'Mfanyakazi', 'Cheo', 'Mshahara Ghafi', 'PAYE', 'SDL 3.5%', 'Mshahara Halisi', 'Hali', 'Njia', 'Rejea']);
    for (const p of summary.payrollItems) {
      const paye = calculateMonthlyPaye(p.grossSalary, p.secondaryEmployment);
      const sdl = summary.sdlApplicable ? Math.round(p.grossSalary * TRA_SDL_RATE) : 0;
      const net = Math.max(0, p.grossSalary + (p.allowances || 0) - paye - (p.otherDeductions || 0));
      rows.push([
        p.periodMonth,
        p.employeeName,
        p.roleTitle || '-',
        String(p.grossSalary),
        String(paye),
        String(sdl),
        String(net),
        p.paymentStatus === 'paid' ? 'Imelipwa' : 'Haijalipwa',
        p.paymentMethod ? getPaymentMethodLabel(p.paymentMethod) : '-',
        p.paymentRef || '-',
      ]);
    }
  }

  const pushExpSection = (title: string, list: TraExpenseItem[]) => {
    if (list.length === 0) return;
    rows.push([]);
    rows.push([title]);
    rows.push(['Tarehe', 'Aina', 'Maelezo', 'Risiti/EFD', 'Hali', 'Njia', 'Kiasi (TZS)']);
    for (const e of list) {
      rows.push([
        e.date,
        e.category,
        e.description,
        e.receiptRef || '-',
        e.paymentStatus === 'pending' ? 'Haijalipwa' : 'Imelipwa',
        e.paymentMethod ? getPaymentMethodLabel(e.paymentMethod) : '-',
        String(e.amount),
      ]);
    }
  };

  pushExpSection('3. MATUMIZI YA OFISI', summary.officeItems);
  pushExpSection('4. MATUMIZI MENGINE', summary.otherItems);

  if (summary.vatPaymentItems.length > 0) {
    rows.push([]);
    rows.push(['5. MALIPO YA VAT (TRA)']);
    rows.push(['Mwezi', 'Tarehe', 'Maelezo', 'Control/PRN', 'Hali', 'Njia', 'Kiasi (TZS)']);
    for (const v of summary.vatPaymentItems) {
      rows.push([
        v.periodMonth,
        v.date,
        v.description,
        v.controlNumber || '-',
        v.paymentStatus === 'pending' ? 'Haijalipwa' : 'Imelipwa',
        getPaymentMethodLabel(v.paymentMethod),
        String(v.amount),
      ]);
    }
  }

  const csvBody = '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (company.companyName || 'MM-MICROFINANCE').replace(/[^a-zA-Z0-9_-]/g, '_');
  a.href = url;
  a.download = `Mapato_Matumizi_${safeName}_${summary.start}_${summary.end}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export { formatTZS };
