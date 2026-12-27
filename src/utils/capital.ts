import { CompanySettings, Loan, Repayment } from '../types';
import { formatTZS, todayISO } from './finance';
import { calculateMonthlyPaye, TraPaymentMethod, TraStoreState } from './traTax';

export type CapitalPeriodType = 'month' | 'year';

export interface CapitalInjection {
  id: string;
  date: string; // YYYY-MM-DD (used for Accounting Cash Book & Ledger posting date)
  periodType: CapitalPeriodType;
  periodKey: string; // 'YYYY-MM' when periodType === 'month', 'YYYY' when 'year'
  amount: number;
  channel: TraPaymentMethod;
  source: string;
  reference: string;
  notes: string;
  createdAt: string;
}

export interface CapitalSettings {
  enforceCapitalLimit: boolean;
  minimumReserve: number;
  includePrincipalRecovered: boolean;
  includeInterestEarned: boolean;
  subtractOperatingOutflows: boolean;
  settingsVersion?: number;
}

export interface CapitalStoreState {
  settings: CapitalSettings;
  injections: CapitalInjection[];
}

export const CAPITAL_STORE_KEY = 'mm_capital_store_v1';
export const CAPITAL_STORE_UPDATED_EVENT = 'mm-capital-store-updated';

export const CAPITAL_SOURCE_PRESETS = [
  'Mtaji wa Mmiliki / Wanahisa',
  'Ongezeko la Mtaji wa Mwaka',
  'Ongezeko la Mtaji wa Mwezi',
  'Mkopo wa Benki / Mwekezaji',
  'Faida Iliyowekezwa Tena',
  'Mchango wa Mshirika',
];

export function getDefaultCapitalSettings(): CapitalSettings {
  return {
    enforceCapitalLimit: true,
    minimumReserve: 0,
    includePrincipalRecovered: true,
    includeInterestEarned: true,
    subtractOperatingOutflows: false,
    settingsVersion: 2,
  };
}

export function loadCapitalStore(): CapitalStoreState {
  const fallback: CapitalStoreState = {
    settings: getDefaultCapitalSettings(),
    injections: [],
  };
  try {
    const raw = localStorage.getItem(CAPITAL_STORE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<CapitalStoreState>;
    const rawSettings: Partial<CapitalSettings> = parsed.settings || {};
    const injections: CapitalInjection[] = Array.isArray(parsed.injections)
      ? parsed.injections
          .filter((item): item is CapitalInjection => Boolean(item && typeof item === 'object'))
          .map((item) => {
            const periodType: CapitalPeriodType = item.periodType === 'year' ? 'year' : 'month';
            const fallbackDate = typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
              ? item.date
              : todayISO();
            const fallbackKey = periodType === 'year' ? fallbackDate.slice(0, 4) : fallbackDate.slice(0, 7);
            const periodKey =
              typeof item.periodKey === 'string' &&
              (periodType === 'year' ? /^\d{4}$/.test(item.periodKey) : /^\d{4}-\d{2}$/.test(item.periodKey))
                ? item.periodKey
                : fallbackKey;
            const channel: TraPaymentMethod =
              item.channel === 'cash' || item.channel === 'mobile_money' || item.channel === 'bank'
                ? item.channel
                : 'bank';
            return {
              id: typeof item.id === 'string' && item.id ? item.id : `cap_${Date.now()}`,
              date: fallbackDate,
              periodType,
              periodKey,
              amount: Math.max(0, Math.round(Number(item.amount) || 0)),
              channel,
              source: typeof item.source === 'string' && item.source.trim() ? item.source.trim() : 'Mtaji wa Mmiliki / Wanahisa',
              reference: typeof item.reference === 'string' ? item.reference.trim() : '',
              notes: typeof item.notes === 'string' ? item.notes.trim() : '',
              createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
            };
          })
          .filter((i) => i.amount > 0)
      : [];

    const isLegacySettings = (Number(rawSettings.settingsVersion) || 0) < 2;

    return {
      settings: {
        enforceCapitalLimit:
          typeof rawSettings.enforceCapitalLimit === 'boolean'
            ? rawSettings.enforceCapitalLimit
            : true,
        minimumReserve: Math.max(0, Math.round(Number(rawSettings.minimumReserve) || 0)),
        includePrincipalRecovered: isLegacySettings
          ? true
          : typeof rawSettings.includePrincipalRecovered === 'boolean'
            ? rawSettings.includePrincipalRecovered
            : true,
        includeInterestEarned: isLegacySettings
          ? true
          : typeof rawSettings.includeInterestEarned === 'boolean'
            ? rawSettings.includeInterestEarned
            : true,
        subtractOperatingOutflows:
          typeof rawSettings.subtractOperatingOutflows === 'boolean'
            ? rawSettings.subtractOperatingOutflows
            : false,
        settingsVersion: 2,
      },
      injections,
    };
  } catch {
    return fallback;
  }
}

export function saveCapitalStore(state: CapitalStoreState): void {
  try {
    localStorage.setItem(CAPITAL_STORE_KEY, JSON.stringify(state));
    window.dispatchEvent(new Event(CAPITAL_STORE_UPDATED_EVENT));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function getCapitalChannelLabel(channel: TraPaymentMethod): string {
  if (channel === 'cash') return 'Fedha Taslimu';
  if (channel === 'mobile_money') return 'Mitandao ya Simu';
  return 'Benki';
}

const SW_MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mac',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export function formatCapitalPeriodLabel(periodType: CapitalPeriodType, periodKey: string): string {
  if (periodType === 'year') {
    return `Mwaka ${periodKey}`;
  }
  const [y, m] = periodKey.split('-');
  const mIdx = Math.max(0, Math.min(11, (Number(m) || 1) - 1));
  return `${SW_MONTH_SHORT[mIdx]} ${y}`;
}

export interface CapitalPeriodRow {
  periodKey: string;
  label: string;
  capitalAdded: number;
  capitalEntriesCount: number;
  loansDisbursed: number;
  loansCount: number;
  principalRecovered: number;
  interestAndPenalty: number;
  operatingOutflows: number;
  netMovement: number;
}

export interface CapitalSummary {
  settings: CapitalSettings;
  totalInjected: number;
  totalInjectedByChannel: {
    cash: number;
    bank: number;
    mobile_money: number;
  };
  totalDisbursed: number;
  principalRecovered: number;
  interestAndPenaltyEarned: number;
  totalRepaymentsRecovered: number;
  repaymentsAddedToCapital: number;
  operatingOutflowsPaid: number;
  poolAdditions: number;
  poolDeductions: number;
  availableCapital: number;
  minimumReserve: number;
  lendableAboveFloor: number;
  utilizationPct: number;
  isBelowMinimum: boolean;
  isBlockingLoans: boolean;
  byYear: CapitalPeriodRow[];
  byMonth: CapitalPeriodRow[];
}

function getRepaymentSplit(rep: Repayment): { principal: number; interestAndPenalty: number } {
  const rawAmt = Math.max(0, Math.round(Number(rep.amount) || 0));
  const p = Math.max(0, Math.round(Number(rep.principalPortion) || 0));
  const intr = Math.max(0, Math.round(Number(rep.interestPortion) || 0));
  const pen = Math.max(0, Math.round(Number(rep.penaltyPortion) || 0));
  const totalSplit = p + intr + pen;
  if (totalSplit > 0) {
    const remainder = rawAmt > totalSplit ? rawAmt - totalSplit : 0;
    return { principal: p + remainder, interestAndPenalty: intr + pen };
  }
  return { principal: rawAmt, interestAndPenalty: 0 };
}

function computePaidOperatingOutflows(traStore?: TraStoreState | null): {
  total: number;
  byDate: { date: string; amount: number }[];
} {
  if (!traStore) return { total: 0, byDate: [] };
  const byDate: { date: string; amount: number }[] = [];
  let total = 0;

  for (const exp of traStore.expenses || []) {
    if (exp.paymentStatus === 'pending') continue;
    const amt = Math.max(0, Math.round(Number(exp.amount) || 0));
    if (amt <= 0) continue;
    const date = exp.paidDate || exp.date || todayISO();
    total += amt;
    byDate.push({ date, amount: amt });
  }

  for (const p of traStore.payroll || []) {
    if (p.paymentStatus !== 'paid') continue;
    const gross = Math.max(0, Math.round(Number(p.grossSalary) || 0));
    const allowances = Math.max(0, Math.round(Number(p.allowances) || 0));
    const totalEmol = gross + allowances;
    if (totalEmol <= 0) continue;
    const paye = calculateMonthlyPaye(gross, p.secondaryEmployment);
    const otherDed = Math.max(0, Math.round(Number(p.otherDeductions) || 0));
    const netPay = Math.max(0, totalEmol - paye - otherDed);
    if (netPay <= 0) continue;
    const date = p.paidDate || `${p.periodMonth || todayISO().slice(0, 7)}-28`;
    total += netPay;
    byDate.push({ date, amount: netPay });
  }

  for (const v of traStore.vatPayments || []) {
    if (v.paymentStatus === 'pending') continue;
    const amt = Math.max(0, Math.round(Number(v.amount) || 0));
    if (amt <= 0) continue;
    const date = v.date || todayISO();
    total += amt;
    byDate.push({ date, amount: amt });
  }

  return { total, byDate };
}

export function computeCapitalSummary(params: {
  capitalStore: CapitalStoreState;
  loans: Loan[];
  repayments: Repayment[];
  traStore?: TraStoreState | null;
}): CapitalSummary {
  const { capitalStore, loans, repayments, traStore } = params;
  const settings = capitalStore.settings;

  const totalInjectedByChannel = {
    cash: 0,
    bank: 0,
    mobile_money: 0,
  };
  let totalInjected = 0;

  const yearMap = new Map<string, CapitalPeriodRow>();
  const monthMap = new Map<string, CapitalPeriodRow>();

  const ensureRow = (map: Map<string, CapitalPeriodRow>, key: string, type: CapitalPeriodType): CapitalPeriodRow => {
    let row = map.get(key);
    if (!row) {
      row = {
        periodKey: key,
        label: formatCapitalPeriodLabel(type, key),
        capitalAdded: 0,
        capitalEntriesCount: 0,
        loansDisbursed: 0,
        loansCount: 0,
        principalRecovered: 0,
        interestAndPenalty: 0,
        operatingOutflows: 0,
        netMovement: 0,
      };
      map.set(key, row);
    }
    return row;
  };

  for (const inj of capitalStore.injections) {
    const amt = Math.max(0, Math.round(Number(inj.amount) || 0));
    if (amt <= 0) continue;
    totalInjected += amt;
    totalInjectedByChannel[inj.channel] += amt;

    const yearKey = inj.periodKey.slice(0, 4);
    const yRow = ensureRow(yearMap, yearKey, 'year');
    yRow.capitalAdded += amt;
    yRow.capitalEntriesCount += 1;

    const monthKey = inj.periodType === 'month' ? inj.periodKey : inj.date.slice(0, 7);
    const mRow = ensureRow(monthMap, monthKey, 'month');
    mRow.capitalAdded += amt;
    mRow.capitalEntriesCount += 1;
  }

  let totalDisbursed = 0;
  for (const loan of loans) {
    const principal = Math.max(0, Math.round(Number(loan.principal) || 0));
    if (principal <= 0) continue;
    totalDisbursed += principal;
    const d = loan.startDate || todayISO();
    const yRow = ensureRow(yearMap, d.slice(0, 4), 'year');
    yRow.loansDisbursed += principal;
    yRow.loansCount += 1;
    const mRow = ensureRow(monthMap, d.slice(0, 7), 'month');
    mRow.loansDisbursed += principal;
    mRow.loansCount += 1;
  }

  let principalRecovered = 0;
  let interestAndPenaltyEarned = 0;
  for (const rep of repayments) {
    const split = getRepaymentSplit(rep);
    principalRecovered += split.principal;
    interestAndPenaltyEarned += split.interestAndPenalty;
    const d = rep.paymentDate || todayISO();
    const yRow = ensureRow(yearMap, d.slice(0, 4), 'year');
    yRow.principalRecovered += split.principal;
    yRow.interestAndPenalty += split.interestAndPenalty;
    const mRow = ensureRow(monthMap, d.slice(0, 7), 'month');
    mRow.principalRecovered += split.principal;
    mRow.interestAndPenalty += split.interestAndPenalty;
  }

  const paidOutflows = computePaidOperatingOutflows(traStore);
  for (const o of paidOutflows.byDate) {
    const yRow = ensureRow(yearMap, o.date.slice(0, 4), 'year');
    yRow.operatingOutflows += o.amount;
    const mRow = ensureRow(monthMap, o.date.slice(0, 7), 'month');
    mRow.operatingOutflows += o.amount;
  }

  const finalizeRow = (row: CapitalPeriodRow): CapitalPeriodRow => {
    const additions =
      row.capitalAdded +
      (settings.includePrincipalRecovered ? row.principalRecovered : 0) +
      (settings.includeInterestEarned ? row.interestAndPenalty : 0);
    const deductions =
      row.loansDisbursed + (settings.subtractOperatingOutflows ? row.operatingOutflows : 0);
    return {
      ...row,
      netMovement: additions - deductions,
    };
  };

  const byYear = Array.from(yearMap.values())
    .map(finalizeRow)
    .sort((a, b) => b.periodKey.localeCompare(a.periodKey));

  const byMonth = Array.from(monthMap.values())
    .map(finalizeRow)
    .sort((a, b) => b.periodKey.localeCompare(a.periodKey));

  const totalRepaymentsRecovered = principalRecovered + interestAndPenaltyEarned;
  const repaymentsAddedToCapital =
    (settings.includePrincipalRecovered ? principalRecovered : 0) +
    (settings.includeInterestEarned ? interestAndPenaltyEarned : 0);

  const poolAdditions = totalInjected + repaymentsAddedToCapital;

  const poolDeductions =
    totalDisbursed + (settings.subtractOperatingOutflows ? paidOutflows.total : 0);

  const availableCapital = poolAdditions - poolDeductions;
  const minimumReserve = Math.max(0, Math.round(settings.minimumReserve));
  const lendableAboveFloor = Math.max(0, availableCapital - minimumReserve);
  const utilizationPct =
    poolAdditions > 0 ? Math.min(999, Math.round((poolDeductions / poolAdditions) * 100)) : totalDisbursed > 0 ? 100 : 0;
  const isBelowMinimum = availableCapital <= minimumReserve;
  const isBlockingLoans = settings.enforceCapitalLimit && isBelowMinimum;

  return {
    settings,
    totalInjected,
    totalInjectedByChannel,
    totalDisbursed,
    principalRecovered,
    interestAndPenaltyEarned,
    totalRepaymentsRecovered,
    repaymentsAddedToCapital,
    operatingOutflowsPaid: paidOutflows.total,
    poolAdditions,
    poolDeductions,
    availableCapital,
    minimumReserve,
    lendableAboveFloor,
    utilizationPct,
    isBelowMinimum,
    isBlockingLoans,
    byYear,
    byMonth,
  };
}

export interface CapitalEligibilityResult {
  allowed: boolean;
  reason?: 'below_minimum' | 'exceeds_lendable';
  availableCapital: number;
  minimumReserve: number;
  lendableAboveFloor: number;
  requestedPrincipal: number;
  remainingAfterLoan: number;
  shortfall: number;
  message: string;
}

export function checkLoanCapitalEligibility(
  summary: CapitalSummary,
  requestedPrincipal: number,
): CapitalEligibilityResult {
  const req = Math.max(0, Math.round(Number(requestedPrincipal) || 0));
  const remainingAfterLoan = summary.availableCapital - req;

  if (!summary.settings.enforceCapitalLimit) {
    return {
      allowed: true,
      availableCapital: summary.availableCapital,
      minimumReserve: summary.minimumReserve,
      lendableAboveFloor: summary.lendableAboveFloor,
      requestedPrincipal: req,
      remainingAfterLoan,
      shortfall: 0,
      message: '',
    };
  }

  if (summary.isBelowMinimum) {
    const neededToReachFloor = Math.max(0, summary.minimumReserve - summary.availableCapital);
    const shortfall = neededToReachFloor + req;
    return {
      allowed: false,
      reason: 'below_minimum',
      availableCapital: summary.availableCapital,
      minimumReserve: summary.minimumReserve,
      lendableAboveFloor: summary.lendableAboveFloor,
      requestedPrincipal: req,
      remainingAfterLoan,
      shortfall,
      message:
        `Mkopo umezuiwa! Mtaji uliopo (${formatTZS(summary.availableCapital)}) umefikia au umeshuka chini ya kiwango cha chini cha tahadhari (${formatTZS(summary.minimumReserve)}). ` +
        `Mikopo haitatoka hadi mtaji uongezwe${shortfall > 0 ? ` kwa angalau ${formatTZS(shortfall)}` : ''} kupitia kipengele cha "Mtaji wa Mikopo".`,
    };
  }

  if (req > 0 && remainingAfterLoan < summary.minimumReserve) {
    const shortfall = req - summary.lendableAboveFloor;
    return {
      allowed: false,
      reason: 'exceeds_lendable',
      availableCapital: summary.availableCapital,
      minimumReserve: summary.minimumReserve,
      lendableAboveFloor: summary.lendableAboveFloor,
      requestedPrincipal: req,
      remainingAfterLoan,
      shortfall,
      message:
        `Mkopo wa ${formatTZS(req)} umezuiwa! Kiasi kinachoruhusiwa kutolewa sasa (juu ya kiwango cha chini cha ${formatTZS(summary.minimumReserve)}) ni ${formatTZS(summary.lendableAboveFloor)} pekee ` +
        `(Mtaji uliopo: ${formatTZS(summary.availableCapital)}). Ongeza angalau ${formatTZS(shortfall)} kwenye "Mtaji wa Mikopo".`,
    };
  }

  return {
    allowed: true,
    availableCapital: summary.availableCapital,
    minimumReserve: summary.minimumReserve,
    lendableAboveFloor: summary.lendableAboveFloor,
    requestedPrincipal: req,
    remainingAfterLoan,
    shortfall: 0,
    message: '',
  };
}

function csvCell(val: string | number): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function downloadCapitalCsv(
  company: CompanySettings,
  summary: CapitalSummary,
  store: CapitalStoreState,
): void {
  const lines: string[] = [];
  lines.push(`Ripoti ya Mtaji wa Mikopo,${csvCell(company.companyName || 'MM-MICROFINANCE')}`);
  lines.push(`Tarehe ya Ripoti,${todayISO()}`);
  lines.push('');
  lines.push('MUHTASARI WA MTAJI');
  lines.push(`Jumla ya Mtaji Uliowekwa,${summary.totalInjected}`);
  lines.push(`Mtaji Uliorudishwa (Principal),${summary.principalRecovered}`);
  lines.push(`Riba & Adhabu Zilizokusanywa,${summary.interestAndPenaltyEarned}`);
  lines.push(`Jumla ya Mikopo Iliyotolewa,${summary.totalDisbursed}`);
  lines.push(`Matumizi Yaliyolipwa (Ofisi/Mishahara/VAT),${summary.operatingOutflowsPaid}`);
  lines.push(`Mtaji Uliopo Sasa,${summary.availableCapital}`);
  lines.push(`Kiwango cha Chini cha Tahadhari,${summary.minimumReserve}`);
  lines.push(`Kiasi Kinachoruhusiwa Kutolewa,${summary.lendableAboveFloor}`);
  lines.push('');
  lines.push('MUHTASARI KWA MWAKA');
  lines.push('Mwaka,Mtaji Uliowekwa,Mikopo Iliyotolewa,Mtaji Uliorudishwa,Riba & Adhabu,Matumizi,Salio la Kipindi');
  for (const r of summary.byYear) {
    lines.push(
      [r.periodKey, r.capitalAdded, r.loansDisbursed, r.principalRecovered, r.interestAndPenalty, r.operatingOutflows, r.netMovement]
        .map(csvCell)
        .join(','),
    );
  }
  lines.push('');
  lines.push('HISTORIA YA ONGEZEKO LA MTAJI');
  lines.push('Tarehe,Aina ya Kipindi,Kipindi,Kiasi (TZS),Njia ya Malipo,Chanzo,Rejea,Maelezo');
  const sorted = [...store.injections].sort((a, b) => b.date.localeCompare(a.date));
  for (const inj of sorted) {
    lines.push(
      [
        inj.date,
        inj.periodType === 'year' ? 'Mwaka' : 'Mwezi',
        inj.periodKey,
        inj.amount,
        getCapitalChannelLabel(inj.channel),
        inj.source,
        inj.reference,
        inj.notes,
      ]
        .map(csvCell)
        .join(','),
    );
  }

  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mtaji-wa-mikopo-${todayISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
