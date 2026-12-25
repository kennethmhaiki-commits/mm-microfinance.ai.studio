import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownUp,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Layers,
  Plus,
  Scale,
  Search,
  Settings2,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { CompanySettings, Customer, Loan, Repayment } from '../types';
import { formatDateSW, formatTZS, todayISO } from '../utils/finance';
import {
  getTraPeriodBounds,
  loadTraStore,
  TRA_STORE_UPDATED_EVENT,
  TraPaymentMethod,
  TraPeriodMode,
  TraStoreState,
} from '../utils/traTax';
import {
  ACCOUNT_CATEGORY_LABELS,
  AccountingSourceType,
  AccountingStoreState,
  CHART_OF_ACCOUNTS,
  computeAccountingReport,
  loadAccountingStore,
  ManualJournalEntry,
  OpeningBalances,
  saveAccountingStore,
  SOURCE_LABELS,
} from '../utils/accounting';
import {
  AccountingSheetTab,
  downloadAccountingExcelWorkbook,
  downloadAccountingPackPdf,
  downloadAccountingSheetCsv,
} from '../services/accountingExport';
import {
  CAPITAL_STORE_UPDATED_EVENT,
  CapitalStoreState,
  loadCapitalStore,
} from '../utils/capital';

interface AccountingSheetsViewProps {
  company: CompanySettings;
  customers: Customer[];
  loans: Loan[];
  repayments: Repayment[];
  onOpenExpenses: () => void;
  onOpenTraReturns: () => void;
}

type PeriodOption = TraPeriodMode | 'all';

const SHEET_TABS: { id: AccountingSheetTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Muhtasari', icon: Layers },
  { id: 'journal', label: 'Daftari Kuu', icon: BookOpen },
  { id: 'cashbook', label: 'Kitabu cha Fedha', icon: Wallet },
  { id: 'ledger', label: 'Leja Kuu', icon: ClipboardList },
  { id: 'trial_balance', label: 'Mizani ya Majaribio', icon: Scale },
  { id: 'income_statement', label: 'Mapato & Hasara', icon: TrendingUp },
  { id: 'balance_sheet', label: 'Mizani ya Mali', icon: Landmark },
  { id: 'cash_flow', label: 'Mtiririko wa Fedha', icon: ArrowDownUp },
  { id: 'aging', label: 'Umri wa Madeni', icon: AlertTriangle },
  { id: 'setup', label: 'Kufungulia & Mwongozo', icon: Settings2 },
];

const SOURCE_OPTIONS: { value: AccountingSourceType | 'all'; label: string }[] = [
  { value: 'all', label: 'Vyanzo Vyote' },
  { value: 'opening', label: 'Salio la Kufungulia' },
  { value: 'loan_disbursement', label: 'Utoaji wa Mikopo' },
  { value: 'repayment', label: 'Marejesho ya Mikopo' },
  { value: 'fee_income', label: 'Ada za Huduma' },
  { value: 'payroll', label: 'Mishahara (Payroll)' },
  { value: 'office_expense', label: 'Matumizi ya Ofisi' },
  { value: 'other_expense', label: 'Matumizi Mengine' },
  { value: 'vat_payment', label: 'Malipo ya VAT' },
  { value: 'capital_injection', label: 'Ongezeko la Mtaji' },
  { value: 'manual', label: 'Maingizo ya Mwongozo' },
];

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

const QUICK_MANUAL_PRESETS: {
  label: string;
  debit: string;
  credit: string;
  section: 'operating' | 'investing' | 'financing';
  desc: string;
}[] = [
  {
    label: 'Uwekezaji wa Mtaji (Benki)',
    debit: '1020',
    credit: '3010',
    section: 'financing',
    desc: 'Mtaji wa ziada uliowekwa kwenye akaunti ya benki',
  },
  {
    label: 'Ununuzi wa Mali za Kudumu',
    debit: '1500',
    credit: '1020',
    section: 'investing',
    desc: 'Ununuzi wa kompyuta/samani/vifaa vya ofisi',
  },
  {
    label: 'Mkopo kutoka Benki/Mwekezaji',
    debit: '1020',
    credit: '2300',
    section: 'financing',
    desc: 'Mkopo wa mtaji uliopokelewa na kampuni',
  },
  {
    label: 'Uchukuaji wa Mmiliki (Drawings)',
    debit: '3030',
    credit: '1020',
    section: 'financing',
    desc: 'Fedha alizochukua mmiliki kwa matumizi binafsi',
  },
  {
    label: 'Uchakavu wa Mali (Depreciation)',
    debit: '5300',
    credit: '1510',
    section: 'operating',
    desc: 'Gharama ya uchakavu wa mali za kudumu kwa kipindi',
  },
  {
    label: 'Futa Deni Baya (Bad Debt)',
    debit: '5400',
    credit: '1200',
    section: 'operating',
    desc: 'Marekebisho ya mkopo usio na matumaini ya kulipika',
  },
];

export const AccountingSheetsView: React.FC<AccountingSheetsViewProps> = ({
  company,
  customers,
  loans,
  repayments,
  onOpenExpenses,
  onOpenTraReturns,
}) => {
  const today = todayISO();
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();
  const currentMonth = today.slice(0, 7);

  const [traStore, setTraStore] = useState<TraStoreState>(() => loadTraStore(company));
  const [accountingStore, setAccountingStore] = useState<AccountingStoreState>(() =>
    loadAccountingStore(),
  );
  const [capitalStore, setCapitalStore] = useState<CapitalStoreState>(() =>
    loadCapitalStore(),
  );
  const [tab, setTab] = useState<AccountingSheetTab>('overview');
  const [periodMode, setPeriodMode] = useState<PeriodOption>('all');
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(
    (Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4,
  );
  const [customStart, setCustomStart] = useState(`${currentYear}-01-01`);
  const [customEnd, setCustomEnd] = useState(today);

  // Filters
  const [journalSearch, setJournalSearch] = useState('');
  const [journalSource, setJournalSource] = useState<AccountingSourceType | 'all'>('all');
  const [cashChannelFilter, setCashChannelFilter] = useState<'all' | TraPaymentMethod>('all');
  const [selectedLedgerCode, setSelectedLedgerCode] = useState('1020');
  const [hideZeroTrialRows, setHideZeroTrialRows] = useState(true);

  // Export status
  const [exportingPdf, setExportingPdf] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');

  // Setup: Manual journal form
  const [mjDate, setMjDate] = useState(today);
  const [mjRef, setMjRef] = useState('');
  const [mjDesc, setMjDesc] = useState('');
  const [mjDebit, setMjDebit] = useState('1020');
  const [mjCredit, setMjCredit] = useState('3010');
  const [mjAmount, setMjAmount] = useState('');
  const [mjSection, setMjSection] = useState<'operating' | 'investing' | 'financing'>('financing');
  const [mjError, setMjError] = useState('');

  // Keep synced with TRA/Expenses and Capital store updates
  useEffect(() => {
    const syncTra = () => setTraStore(loadTraStore(company));
    const syncCap = () => setCapitalStore(loadCapitalStore());
    const syncBoth = () => {
      syncTra();
      syncCap();
    };
    window.addEventListener(TRA_STORE_UPDATED_EVENT, syncTra);
    window.addEventListener(CAPITAL_STORE_UPDATED_EVENT, syncCap);
    window.addEventListener('storage', syncBoth);
    return () => {
      window.removeEventListener(TRA_STORE_UPDATED_EVENT, syncTra);
      window.removeEventListener(CAPITAL_STORE_UPDATED_EVENT, syncCap);
      window.removeEventListener('storage', syncBoth);
    };
  }, [company]);

  const persistStore = (next: AccountingStoreState) => {
    setAccountingStore(next);
    saveAccountingStore(next);
  };

  const flashNotice = (msg: string) => {
    setSaveNotice(msg);
    window.setTimeout(() => setSaveNotice(''), 2600);
  };

  const period = useMemo(() => {
    if (periodMode === 'all') {
      const dates: string[] = [accountingStore.openingBalances.asOfDate || `${currentYear}-01-01`];
      loans.forEach((l) => l.startDate && dates.push(l.startDate));
      repayments.forEach((r) => r.paymentDate && dates.push(r.paymentDate));
      traStore.expenses.forEach((e) => e.date && dates.push(e.date));
      capitalStore.injections.forEach((c) => c.date && dates.push(c.date));
      accountingStore.manualEntries.forEach((m) => m.date && dates.push(m.date));
      dates.sort();
      const minDate = dates[0] || `${currentYear}-01-01`;
      return {
        start: minDate,
        end: today,
        label: 'Kumbukumbu Zote (Hadi Leo)',
      };
    }
    const b = getTraPeriodBounds({
      mode: periodMode,
      month: selectedMonth,
      year: selectedYear,
      quarter: selectedQuarter,
      customStart,
      customEnd,
      financialYearEndMonth: traStore.profile.financialYearEndMonth,
    });
    return { start: b.start, end: b.end, label: b.label };
  }, [
    periodMode,
    selectedMonth,
    selectedYear,
    selectedQuarter,
    customStart,
    customEnd,
    traStore.profile.financialYearEndMonth,
    traStore.expenses,
    capitalStore.injections,
    accountingStore.openingBalances.asOfDate,
    accountingStore.manualEntries,
    loans,
    repayments,
    currentYear,
    today,
  ]);

  const report = useMemo(
    () =>
      computeAccountingReport({
        company,
        customers,
        loans,
        repayments,
        traStore,
        accountingStore,
        capitalInjections: capitalStore.injections,
        periodStart: period.start,
        periodEnd: period.end,
        periodLabel: period.label,
      }),
    [company, customers, loans, repayments, traStore, accountingStore, capitalStore.injections, period],
  );

  const filteredJournal = useMemo(() => {
    const q = journalSearch.trim().toLowerCase();
    return report.periodJournal.filter((e) => {
      if (journalSource !== 'all' && e.source !== journalSource) return false;
      if (!q) return true;
      return (
        e.description.toLowerCase().includes(q) ||
        e.reference.toLowerCase().includes(q) ||
        e.lines.some(
          (l) =>
            l.accountCode.toLowerCase().includes(q) || l.accountName.toLowerCase().includes(q),
        )
      );
    });
  }, [report.periodJournal, journalSearch, journalSource]);

  const filteredCashRows = useMemo(() => {
    if (cashChannelFilter === 'all') return report.cashRows;
    return report.cashRows.filter((r) => r.channel === cashChannelFilter);
  }, [report.cashRows, cashChannelFilter]);

  const visibleTrialRows = useMemo(() => {
    if (!hideZeroTrialRows) return report.trialBalanceRows;
    return report.trialBalanceRows.filter(
      (r) =>
        r.closingDebit > 0 || r.closingCredit > 0 || r.periodDebit > 0 || r.periodCredit > 0,
    );
  }, [report.trialBalanceRows, hideZeroTrialRows]);

  const overviewChartData = useMemo(
    () => [
      { name: 'Mapato', value: report.incomeStatement.totalIncome, color: '#047857' },
      { name: 'Matumizi', value: report.incomeStatement.totalExpenses, color: '#e11d48' },
      {
        name: 'Faida/Hasara',
        value: Math.max(0, report.incomeStatement.profitBeforeTax),
        color: '#2563eb',
      },
      { name: 'Mali (Assets)', value: Math.max(0, report.balanceSheet.totalAssets), color: '#0f172a' },
      {
        name: 'Mtaji (Equity)',
        value: Math.max(0, report.balanceSheet.totalEquity),
        color: '#d97706',
      },
    ],
    [report],
  );

  const handleUpdateOpening = (field: keyof OpeningBalances, value: string) => {
    const nextVal = field === 'asOfDate' ? value : Math.max(0, Math.round(Number(value) || 0));
    persistStore({
      ...accountingStore,
      openingBalances: {
        ...accountingStore.openingBalances,
        [field]: nextVal,
      },
    });
  };

  const handleAddManualJournal = (e: React.FormEvent) => {
    e.preventDefault();
    setMjError('');
    const amt = Math.round(Number(mjAmount) || 0);
    if (amt <= 0) {
      setMjError('Weka kiasi halali kikubwa kuliko 0.');
      return;
    }
    if (mjDebit === mjCredit) {
      setMjError('Akaunti ya Debit na Credit haziwezi kuwa sawa.');
      return;
    }
    if (!mjDesc.trim()) {
      setMjError('Weka maelezo ya muamala huu.');
      return;
    }
    const entry: ManualJournalEntry = {
      id: makeId('mj'),
      date: mjDate || today,
      reference: mjRef.trim() || `JV-${String(accountingStore.manualEntries.length + 1).padStart(3, '0')}`,
      description: mjDesc.trim(),
      debitAccountCode: mjDebit,
      creditAccountCode: mjCredit,
      amount: amt,
      cashFlowSection: mjSection,
      createdAt: new Date().toISOString(),
    };
    persistStore({
      ...accountingStore,
      manualEntries: [entry, ...accountingStore.manualEntries],
    });
    setMjAmount('');
    setMjRef('');
    setMjDesc('');
    flashNotice('Ingizo la kihasibu limehifadhiwa na sheet zote zimesasishwa.');
  };

  const handleDeleteManualJournal = (id: string) => {
    persistStore({
      ...accountingStore,
      manualEntries: accountingStore.manualEntries.filter((m) => m.id !== id),
    });
    flashNotice('Ingizo limefutwa.');
  };

  const handleExportPdf = async () => {
    try {
      setExportingPdf(true);
      await downloadAccountingPackPdf(company, report);
    } finally {
      setExportingPdf(false);
    }
  };

  const activeLedger = report.ledgersByAccount[selectedLedgerCode] || report.ledgersByAccount['1020'];

  return (
    <div className="space-y-5">
      {/* Top Header & Actions */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                Sheet za Mahesabu ya Kihasibu
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                  report.trialBalanced && report.balanceSheet.balanced
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {report.trialBalanced && report.balanceSheet.balanced
                  ? 'Vitabu Vimelingana (Balanced)'
                  : 'Kagua Mizani'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Daftari Kuu, Kitabu cha Fedha, Leja Kuu, Mizani ya Majaribio, Mapato &amp; Hasara,
              Mizani ya Mali, Mtiririko wa Fedha na Umri wa Madeni — zimeunganishwa moja kwa moja
              na kumbukumbu za mikopo, marejesho, mishahara na matumizi ya ofisi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => downloadAccountingExcelWorkbook(company, report)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Pakua Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadAccountingSheetCsv(company, report, tab, selectedLedgerCode)
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>{exportingPdf ? 'Inaandaa...' : 'PDF'}</span>
            </button>
          </div>
        </div>

        {/* Period Controls */}
        <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Kipindi cha Mahesabu
              </label>
              <select
                value={periodMode}
                onChange={(e) => setPeriodMode(e.target.value as PeriodOption)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="all">Kumbukumbu Zote (Hadi Leo)</option>
                <option value="month">Kwa Mwezi</option>
                <option value="quarter">Robo Mwaka (Q1-Q4)</option>
                <option value="year">Mwaka Mzima</option>
                <option value="custom">Tarehe Maalum</option>
              </select>
            </div>

            {periodMode === 'month' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Mwezi</label>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm text-slate-800"
                />
              </div>
            )}

            {periodMode === 'quarter' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Robo</label>
                  <select
                    value={selectedQuarter}
                    onChange={(e) => setSelectedQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm text-slate-800"
                  >
                    <option value={1}>Q1 (Jan - Mac)</option>
                    <option value={2}>Q2 (Apr - Jun)</option>
                    <option value={3}>Q3 (Jul - Sep)</option>
                    <option value={4}>Q4 (Okt - Des)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Mwaka</label>
                  <input
                    type="number"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value) || currentYear)}
                    className="h-9 w-24 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm text-slate-800"
                  />
                </div>
              </>
            )}

            {periodMode === 'year' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Mwaka</label>
                <input
                  type="number"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value) || currentYear)}
                  className="h-9 w-24 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm text-slate-800"
                />
              </div>
            )}

            {periodMode === 'custom' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Kuanzia
                  </label>
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Hadi</label>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm text-slate-800"
                  />
                </div>
              </>
            )}

            <div className="h-9 px-3 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium flex items-center">
              {formatDateSW(report.periodStart)} — {formatDateSW(report.periodEnd)}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenExpenses}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline px-2 py-1 cursor-pointer"
            >
              Fungua Mishahara &amp; Matumizi →
            </button>
            <button
              type="button"
              onClick={onOpenTraReturns}
              className="text-xs font-semibold text-slate-700 hover:text-slate-900 hover:underline px-2 py-1 cursor-pointer"
            >
              Ripoti za TRA →
            </button>
          </div>
        </div>

        {saveNotice && (
          <div className="mt-3 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800">
            {saveNotice}
          </div>
        )}
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">Mapato ya Kipindi (Income)</div>
          <div className="text-lg font-bold text-emerald-700 mt-1">
            {formatTZS(report.incomeStatement.totalIncome)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Riba: {formatTZS(report.incomeStatement.interestIncome)} · Adhabu:{' '}
            {formatTZS(report.incomeStatement.penaltyIncome)}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">Faida / (Hasara) Kabla ya Kodi</div>
          <div
            className={`text-lg font-bold mt-1 ${
              report.incomeStatement.profitBeforeTax >= 0 ? 'text-blue-700' : 'text-rose-700'
            }`}
          >
            {formatTZS(report.incomeStatement.profitBeforeTax)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Baada ya kodi: {formatTZS(report.incomeStatement.netProfitAfterTax)} (
            {report.incomeStatement.netMarginPct.toFixed(1)}%)
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">Jumla ya Mali (Total Assets)</div>
          <div className="text-lg font-bold text-slate-900 mt-1">
            {formatTZS(report.balanceSheet.totalAssets)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Madeni + Mtaji: {formatTZS(report.balanceSheet.totalLiabilitiesAndEquity)}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">Jumla ya Fedha (Cash Book)</div>
          <div className="text-lg font-bold text-amber-700 mt-1">
            {formatTZS(report.balanceSheet.totalCash)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Mikopo Salio: {formatTZS(report.balanceSheet.loansReceivable1200)}
          </div>
        </div>
      </div>

      {/* Sheet Navigation Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200 p-2 shadow-sm overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {SHEET_TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-4">
          {report.openingAutoOffset !== 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <strong>Kumbusha ya Salio la Kufungulia:</strong> Kuna tofauti ya{' '}
                <strong>{formatTZS(Math.abs(report.openingAutoOffset))}</strong> kati ya Mali na
                (Madeni + Mtaji) wa kufungulia. Mfumo umeiweka kwa muda kwenye{' '}
                <em>3020 - Faida Iliyobakizwa</em> ili mizani ilingane.
              </div>
              <button
                type="button"
                onClick={() => setTab('setup')}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold shrink-0 cursor-pointer"
              >
                Rekebisha Salio
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Mlinganisho wa Kihasibu ({report.periodLabel})
                </h3>
                <span className="text-[11px] text-slate-500">Kwa TZS</span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overviewChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                    />
                    <Tooltip formatter={(value) => formatTZS(Number(value) || 0)} />
                    <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                      {overviewChartData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Hali ya Ukaguzi wa Vitabu
              </h3>
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-700 font-medium">Daftari Kuu (Dr = Cr)</span>
                  <span className={report.periodJournalBalanced ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold'}>
                    {report.periodJournalBalanced ? 'IMELINGANA ✓' : 'TOFAUTI!'}
                  </span>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-700 font-medium">Mizani ya Majaribio</span>
                  <span className={report.trialBalanced ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold'}>
                    {report.trialBalanced ? 'IMELINGANA ✓' : 'TOFAUTI!'}
                  </span>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-700 font-medium">Mizani ya Mali (A = L + E)</span>
                  <span className={report.balanceSheet.balanced ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold'}>
                    {report.balanceSheet.balanced ? 'IMELINGANA ✓' : 'TOFAUTI!'}
                  </span>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-700 font-medium">Mtiririko wa Fedha</span>
                  <span className={report.cashFlow.reconciledToCashBook ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold'}>
                    {report.cashFlow.reconciledToCashBook ? 'IMEOANA ✓' : 'KAGUA!'}
                  </span>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                  <span className="text-amber-900 font-medium">PAR &gt; Siku 30</span>
                  <span className="text-amber-900 font-bold">
                    {report.loanAging.par30Pct.toFixed(1)}%
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 pt-1">
                Jumla ya maingizo katika kipindi hiki: <strong>{report.periodJournal.length}</strong>{' '}
                · Maingizo ya mwongozo: <strong>{accountingStore.manualEntries.length}</strong>.
              </p>
            </div>
          </div>

          {/* Quick Sheet Directory Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { id: 'journal' as AccountingSheetTab, title: 'Daftari Kuu (Journal)', desc: `${report.periodJournal.length} maingizo ya double-entry` },
              { id: 'cashbook' as AccountingSheetTab, title: 'Kitabu cha Fedha', desc: `${report.cashRows.length} miamala · Salio ${formatTZS(report.cashClosingBalance)}` },
              { id: 'trial_balance' as AccountingSheetTab, title: 'Mizani ya Majaribio', desc: `Dr/Cr: ${formatTZS(report.trialTotalDebit)}` },
              { id: 'balance_sheet' as AccountingSheetTab, title: 'Mizani ya Mali', desc: `Assets: ${formatTZS(report.balanceSheet.totalAssets)}` },
              { id: 'income_statement' as AccountingSheetTab, title: 'Mapato & Hasara (P&L)', desc: `Faida: ${formatTZS(report.incomeStatement.profitBeforeTax)}` },
              { id: 'cash_flow' as AccountingSheetTab, title: 'Mtiririko wa Fedha', desc: `Net Change: ${formatTZS(report.cashFlow.netCashChange)}` },
              { id: 'aging' as AccountingSheetTab, title: 'Umri wa Madeni', desc: `${report.loanAging.rows.length} mikopo hai · Akiba ${formatTZS(report.loanAging.totalProvision)}` },
              { id: 'setup' as AccountingSheetTab, title: 'Kufungulia & Mwongozo', desc: 'Weka mtaji, mali za kudumu & marekebisho' },
            ].map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => setTab(card.id)}
                className="text-left bg-white hover:bg-emerald-50/40 border border-slate-200 hover:border-emerald-300 rounded-xl p-3.5 transition-colors cursor-pointer"
              >
                <div className="text-sm font-bold text-slate-900">{card.title}</div>
                <div className="text-xs text-slate-600 mt-1">{card.desc}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: GENERAL JOURNAL */}
      {tab === 'journal' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Daftari Kuu la Kihasibu (General Journal)
              </h3>
              <p className="text-xs text-slate-500">
                Kila muamala una rekodi ya Debit na Credit iliyolingana.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={journalSearch}
                  onChange={(e) => setJournalSearch(e.target.value)}
                  placeholder="Tafuta rejea/maelezo..."
                  className="h-9 pl-8 pr-3 rounded-lg border border-slate-300 text-xs w-48 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <select
                value={journalSource}
                onChange={(e) => setJournalSource(e.target.value as AccountingSourceType | 'all')}
                className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                {SOURCE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-900 text-white">
                <tr>
                  <th className="px-3 py-2.5 whitespace-nowrap">Tarehe</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Rejea</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Chanzo</th>
                  <th className="px-3 py-2.5">Maelezo &amp; Akaunti</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Debit (TZS)</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Credit (TZS)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredJournal.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Hakuna maingizo ya kihasibu yaliyopatikana kwa kipindi/vichujio ulivyochagua.
                    </td>
                  </tr>
                ) : (
                  filteredJournal.map((entry) =>
                    entry.lines.map((line, idx) => (
                      <tr
                        key={`${entry.id}_${idx}`}
                        className={idx === 0 ? 'bg-slate-50/60 border-t border-slate-200' : 'bg-white'}
                      >
                        <td className="px-3 py-2 whitespace-nowrap text-slate-700">
                          {idx === 0 ? formatDateSW(entry.date) : ''}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px] text-slate-600">
                          {idx === 0 ? entry.reference : ''}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {idx === 0 ? (
                            <span className="inline-block px-2 py-0.5 rounded bg-slate-200/70 text-slate-700 text-[10px] font-semibold">
                              {SOURCE_LABELS[entry.source]}
                            </span>
                          ) : (
                            ''
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {idx === 0 && (
                            <div className="font-semibold text-slate-900 mb-0.5">
                              {entry.description}
                            </div>
                          )}
                          <div className={`text-[11px] ${line.credit > 0 ? 'pl-5 text-slate-600' : 'text-slate-800'}`}>
                            <span className="font-mono font-semibold">{line.accountCode}</span> —{' '}
                            {line.accountName}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono whitespace-nowrap text-emerald-800">
                          {line.debit > 0 ? formatTZS(line.debit) : '-'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono whitespace-nowrap text-rose-800">
                          {line.credit > 0 ? formatTZS(line.credit) : '-'}
                        </td>
                      </tr>
                    )),
                  )
                )}
              </tbody>
              <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
                <tr>
                  <td colSpan={4} className="px-3 py-2.5 text-right">
                    JUMLA (Kipindi Chote):
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {formatTZS(report.periodJournalTotalDebit)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {formatTZS(report.periodJournalTotalCredit)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CASH BOOK */}
      {tab === 'cashbook' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <div className="text-[11px] text-slate-500 font-medium">1010 · Fedha Taslimu (Cash)</div>
              <div className="text-base font-bold text-slate-900 mt-0.5">
                {formatTZS(report.cashByChannel.cash)}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <div className="text-[11px] text-slate-500 font-medium">1020 · Benki (Bank)</div>
              <div className="text-base font-bold text-slate-900 mt-0.5">
                {formatTZS(report.cashByChannel.bank)}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <div className="text-[11px] text-slate-500 font-medium">1030 · Mitandao ya Simu</div>
              <div className="text-base font-bold text-slate-900 mt-0.5">
                {formatTZS(report.cashByChannel.mobile_money)}
              </div>
            </div>
            <div className="bg-emerald-900 text-white rounded-xl p-3.5">
              <div className="text-[11px] text-emerald-200 font-medium">Jumla ya Fedha (Closing)</div>
              <div className="text-base font-bold mt-0.5">
                {formatTZS(report.cashClosingBalance)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Kitabu cha Fedha (Cash Book)
                </h3>
                <p className="text-xs text-slate-500">
                  Salio la Kufungulia: <strong>{formatTZS(report.cashOpeningBalance)}</strong> ·
                  Mapato: <strong>{formatTZS(report.cashTotalInflow)}</strong> · Matumizi:{' '}
                  <strong>{formatTZS(report.cashTotalOutflow)}</strong>
                </p>
              </div>
              <select
                value={cashChannelFilter}
                onChange={(e) => setCashChannelFilter(e.target.value as 'all' | TraPaymentMethod)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="all">Njia Zote (Cash + Benki + Simu)</option>
                <option value="cash">Fedha Taslimu (Cash)</option>
                <option value="bank">Benki (Bank)</option>
                <option value="mobile_money">Mitandao ya Simu</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-900 text-white">
                  <tr>
                    <th className="px-3 py-2.5 whitespace-nowrap">Tarehe</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Rejea</th>
                    <th className="px-3 py-2.5">Maelezo</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Njia</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Pato / Dr</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Matumizi / Cr</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Salio</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-slate-50 font-semibold text-slate-700">
                    <td className="px-3 py-2 whitespace-nowrap">{formatDateSW(report.periodStart)}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">OPENING</td>
                    <td className="px-3 py-2" colSpan={4}>
                      Salio la Fedha la Kufungulia Kipindi
                    </td>
                    <td className="px-3 py-2 text-right font-mono whitespace-nowrap">
                      {formatTZS(report.cashOpeningBalance)}
                    </td>
                  </tr>
                  {filteredCashRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        Hakuna miamala ya fedha katika kipindi hiki.
                      </td>
                    </tr>
                  ) : (
                    filteredCashRows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 whitespace-nowrap">{formatDateSW(r.date)}</td>
                        <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">{r.reference}</td>
                        <td className="px-3 py-2 text-slate-800">{r.description}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">{r.channelLabel}</td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-700 whitespace-nowrap">
                          {r.inflow > 0 ? formatTZS(r.inflow) : '-'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-rose-700 whitespace-nowrap">
                          {r.outflow > 0 ? formatTZS(r.outflow) : '-'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {formatTZS(r.runningBalance)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: GENERAL LEDGER */}
      {tab === 'ledger' && activeLedger && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Leja Kuu (General Ledger): {activeLedger.account.code} — {activeLedger.account.name}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">{activeLedger.account.description}</p>
            </div>
            <select
              value={selectedLedgerCode}
              onChange={(e) => setSelectedLedgerCode(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-medium bg-white max-w-full sm:max-w-xs"
            >
              {CHART_OF_ACCOUNTS.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 border-b border-slate-100 text-xs">
            <div>
              <span className="text-slate-500">Salio la Mwanzo</span>
              <div className="font-bold text-slate-900 mt-0.5">
                {formatTZS(activeLedger.openingBalance)}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Jumla Debit</span>
              <div className="font-bold text-emerald-700 mt-0.5">
                {formatTZS(activeLedger.totalDebit)}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Jumla Credit</span>
              <div className="font-bold text-rose-700 mt-0.5">
                {formatTZS(activeLedger.totalCredit)}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Salio la Mwisho</span>
              <div className="font-bold text-slate-900 mt-0.5">
                {formatTZS(activeLedger.closingBalance)}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-900 text-white">
                <tr>
                  <th className="px-3 py-2.5 whitespace-nowrap">Tarehe</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Rejea</th>
                  <th className="px-3 py-2.5">Maelezo</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Debit (TZS)</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Credit (TZS)</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Salio</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-slate-50 font-semibold">
                  <td className="px-3 py-2">{formatDateSW(report.periodStart)}</td>
                  <td className="px-3 py-2 font-mono text-[11px]">OPENING</td>
                  <td className="px-3 py-2" colSpan={3}>
                    Salio la Kufungulia Akaunti
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatTZS(activeLedger.openingBalance)}
                  </td>
                </tr>
                {activeLedger.rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Hakuna miamala kwenye akaunti hii kwa kipindi hiki.
                    </td>
                  </tr>
                ) : (
                  activeLedger.rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 whitespace-nowrap">{formatDateSW(r.date)}</td>
                      <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">{r.reference}</td>
                      <td className="px-3 py-2">{r.description}</td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-700 whitespace-nowrap">
                        {r.debit > 0 ? formatTZS(r.debit) : '-'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-rose-700 whitespace-nowrap">
                        {r.credit > 0 ? formatTZS(r.credit) : '-'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold whitespace-nowrap">
                        {formatTZS(r.runningBalance)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: TRIAL BALANCE */}
      {tab === 'trial_balance' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Mizani ya Majaribio (Trial Balance) — Hadi {formatDateSW(report.periodEnd)}
              </h3>
              <p className="text-xs text-slate-500">
                {report.trialBalanced
                  ? 'Jumla ya Debit na Credit zimelingana kikamilifu (Tofauti: Tsh 0).'
                  : `Tahadhari: Tofauti ya ${formatTZS(Math.abs(report.trialTotalDebit - report.trialTotalCredit))}`}
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={hideZeroTrialRows}
                onChange={(e) => setHideZeroTrialRows(e.target.checked)}
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              Ficha akaunti zenye Tsh 0
            </label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-900 text-white">
                <tr>
                  <th className="px-3 py-2.5">Namba</th>
                  <th className="px-3 py-2.5">Jina la Akaunti</th>
                  <th className="px-3 py-2.5">Kundi</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Debit (TZS)</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Credit (TZS)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleTrialRows.map((r) => (
                  <tr
                    key={r.code}
                    className="hover:bg-slate-50 cursor-pointer"
                    onClick={() => {
                      setSelectedLedgerCode(r.code);
                      setTab('ledger');
                    }}
                    title="Bonyeza kuona Leja ya akaunti hii"
                  >
                    <td className="px-3 py-2 font-mono font-semibold text-slate-700">{r.code}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{r.name}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {ACCOUNT_CATEGORY_LABELS[r.category]}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-800 whitespace-nowrap">
                      {r.closingDebit > 0 ? formatTZS(r.closingDebit) : '-'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-rose-800 whitespace-nowrap">
                      {r.closingCredit > 0 ? formatTZS(r.closingCredit) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
                <tr>
                  <td colSpan={3} className="px-3 py-2.5 text-right">
                    JUMLA YA MIZANI:
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {formatTZS(report.trialTotalDebit)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {formatTZS(report.trialTotalCredit)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: INCOME STATEMENT (P&L) */}
      {tab === 'income_statement' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-4">
          <div className="border-b border-slate-200 pb-3">
            <h3 className="text-base font-bold text-slate-900">
              Taarifa ya Mapato na Hasara (Income Statement / Profit &amp; Loss)
            </h3>
            <p className="text-xs text-slate-500">
              {company.companyName || 'MM-MICROFINANCE'} · {report.periodLabel} (
              {formatDateSW(report.periodStart)} — {formatDateSW(report.periodEnd)})
            </p>
          </div>

          <div className="space-y-2 text-sm">
            <div className="font-bold text-emerald-800 bg-emerald-50 px-3 py-1.5 rounded-lg">
              A. MAPATO YA UENDESHAJI (OPERATING INCOME)
            </div>
            <div className="flex justify-between px-3 py-1 border-b border-slate-100">
              <span>4010 — Mapato ya Riba ya Mikopo</span>
              <span className="font-mono font-medium">
                {formatTZS(report.incomeStatement.interestIncome)}
              </span>
            </div>
            <div className="flex justify-between px-3 py-1 border-b border-slate-100">
              <span>4020 — Mapato ya Adhabu za Kuchelewa</span>
              <span className="font-mono font-medium">
                {formatTZS(report.incomeStatement.penaltyIncome)}
              </span>
            </div>
            <div className="flex justify-between px-3 py-1 border-b border-slate-100">
              <span>4030 — Ada za Huduma na Mapato Mengine</span>
              <span className="font-mono font-medium">
                {formatTZS(report.incomeStatement.feeIncome)}
              </span>
            </div>
            <div className="flex justify-between px-3 py-2 font-bold bg-slate-50 rounded-lg text-slate-900">
              <span>JUMLA YA MAPATO</span>
              <span className="font-mono text-emerald-800">
                {formatTZS(report.incomeStatement.totalIncome)}
              </span>
            </div>

            <div className="font-bold text-rose-800 bg-rose-50 px-3 py-1.5 rounded-lg mt-4">
              B. MATUMIZI YA UENDESHAJI (OPERATING EXPENSES)
            </div>
            <div className="flex justify-between px-3 py-1 border-b border-slate-100">
              <span>5010 — Mishahara na Posho za Wafanyakazi</span>
              <span className="font-mono">{formatTZS(report.incomeStatement.salariesExpense)}</span>
            </div>
            <div className="flex justify-between px-3 py-1 border-b border-slate-100">
              <span>5020 — Gharama ya SDL (3.5% Mwajiri)</span>
              <span className="font-mono">{formatTZS(report.incomeStatement.sdlExpense)}</span>
            </div>
            <div className="flex justify-between px-3 py-1 border-b border-slate-100">
              <span>5100 — Matumizi ya Ofisi</span>
              <span className="font-mono">{formatTZS(report.incomeStatement.officeExpense)}</span>
            </div>
            {report.incomeStatement.officeExpenseBreakdown.map((item) => (
              <div
                key={item.category}
                className="flex justify-between pl-8 pr-3 py-0.5 text-xs text-slate-600"
              >
                <span>• {item.category}</span>
                <span className="font-mono">{formatTZS(item.amount)}</span>
              </div>
            ))}
            <div className="flex justify-between px-3 py-1 border-b border-slate-100">
              <span>5200 — Matumizi Mengine ya Uendeshaji</span>
              <span className="font-mono">{formatTZS(report.incomeStatement.otherExpense)}</span>
            </div>
            {report.incomeStatement.otherExpenseBreakdown.map((item) => (
              <div
                key={item.category}
                className="flex justify-between pl-8 pr-3 py-0.5 text-xs text-slate-600"
              >
                <span>• {item.category}</span>
                <span className="font-mono">{formatTZS(item.amount)}</span>
              </div>
            ))}
            <div className="flex justify-between px-3 py-1 border-b border-slate-100">
              <span>5300 — Uchakavu wa Mali (Depreciation)</span>
              <span className="font-mono">
                {formatTZS(report.incomeStatement.depreciationExpense)}
              </span>
            </div>
            <div className="flex justify-between px-3 py-1 border-b border-slate-100">
              <span>5400 — Hasara ya Madeni Mabaya (Bad Debts)</span>
              <span className="font-mono">{formatTZS(report.incomeStatement.badDebtExpense)}</span>
            </div>
            <div className="flex justify-between px-3 py-2 font-bold bg-slate-50 rounded-lg text-slate-900">
              <span>JUMLA YA MATUMIZI</span>
              <span className="font-mono text-rose-800">
                {formatTZS(report.incomeStatement.totalExpenses)}
              </span>
            </div>

            <div className="pt-3 space-y-2">
              <div className="flex justify-between px-3 py-2 font-bold border border-slate-200 rounded-lg">
                <span>FAIDA / (HASARA) KABLA YA KODI</span>
                <span
                  className={`font-mono ${
                    report.incomeStatement.profitBeforeTax >= 0 ? 'text-blue-700' : 'text-rose-700'
                  }`}
                >
                  {formatTZS(report.incomeStatement.profitBeforeTax)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-1.5 text-slate-700">
                <span>Kadirio la Kodi ya Mapato ({report.incomeStatement.taxRegimeLabel})</span>
                <span className="font-mono">-{formatTZS(report.incomeStatement.estimatedTax)}</span>
              </div>
              <div className="flex justify-between px-4 py-3 font-bold text-base bg-slate-900 text-white rounded-xl">
                <span>FAIDA / (HASARA) HALISI BAADA YA KODI</span>
                <span className="font-mono text-amber-300">
                  {formatTZS(report.incomeStatement.netProfitAfterTax)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: BALANCE SHEET */}
      {tab === 'balance_sheet' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Mizani ya Mali (Balance Sheet) — Hadi {formatDateSW(report.periodEnd)}
              </h3>
              <p className="text-xs text-slate-500">
                Mlinganyo wa msingi: MALI (Assets) = MADENI (Liabilities) + MTAJI (Equity)
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold ${
                report.balanceSheet.balanced
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {report.balanceSheet.balanced
                ? 'IMELINGANA (Tofauti: Tsh 0)'
                : `Tofauti: ${formatTZS(report.balanceSheet.difference)}`}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* ASSETS */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-2 text-sm">
              <div className="font-bold text-slate-900 bg-slate-100 px-3 py-2 rounded-lg">
                MALI (ASSETS)
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>1010 — Fedha Taslimu (Cash)</span>
                <span className="font-mono">{formatTZS(report.balanceSheet.cash1010)}</span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>1020 — Akaunti ya Benki (Bank)</span>
                <span className="font-mono">{formatTZS(report.balanceSheet.bank1020)}</span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>1030 — Mitandao ya Simu</span>
                <span className="font-mono">{formatTZS(report.balanceSheet.mobileMoney1030)}</span>
              </div>
              <div className="flex justify-between px-3 py-1.5 font-semibold bg-emerald-50/70 rounded">
                <span>Jumla ya Fedha (Cash &amp; Equivalents)</span>
                <span className="font-mono">{formatTZS(report.balanceSheet.totalCash)}</span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>1200 — Mikopo kwa Wateja (Principal)</span>
                <span className="font-mono">
                  {formatTZS(report.balanceSheet.loansReceivable1200)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>1500 — Mali za Kudumu (Fixed Assets)</span>
                <span className="font-mono">{formatTZS(report.balanceSheet.fixedAssets1500)}</span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>1510 — Uchakavu Uliokusanyika</span>
                <span className="font-mono text-rose-700">
                  -{formatTZS(report.balanceSheet.accDepreciation1510)}
                </span>
              </div>
              <div className="flex justify-between px-4 py-3 font-bold bg-slate-900 text-white rounded-xl mt-4">
                <span>JUMLA YA MALI (ASSETS)</span>
                <span className="font-mono text-amber-300">
                  {formatTZS(report.balanceSheet.totalAssets)}
                </span>
              </div>
            </div>

            {/* LIABILITIES & EQUITY */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-2 text-sm">
              <div className="font-bold text-slate-900 bg-slate-100 px-3 py-2 rounded-lg">
                MADENI (LIABILITIES)
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>2110 — Madeni ya Uendeshaji (Payables)</span>
                <span className="font-mono">{formatTZS(report.balanceSheet.payables2110)}</span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>2120 — Mishahara Inayodaiwa</span>
                <span className="font-mono">
                  {formatTZS(report.balanceSheet.salariesPayable2120)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>2210/2220 — PAYE &amp; SDL (TRA)</span>
                <span className="font-mono">
                  {formatTZS(
                    report.balanceSheet.payePayable2210 + report.balanceSheet.sdlPayable2220,
                  )}
                </span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>2230 — Makato Mengine ya Wafanyakazi</span>
                <span className="font-mono">
                  {formatTZS(report.balanceSheet.otherPayrollPayable2230)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>2240 — VAT Inayodaiwa / (Rejesho)</span>
                <span className="font-mono">{formatTZS(report.balanceSheet.vatPayable2240)}</span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>2300 — Mikopo ya Benki / Wawekezaji</span>
                <span className="font-mono">{formatTZS(report.balanceSheet.borrowings2300)}</span>
              </div>
              <div className="flex justify-between px-3 py-1.5 font-semibold bg-rose-50/70 rounded">
                <span>Jumla ya Madeni</span>
                <span className="font-mono">{formatTZS(report.balanceSheet.totalLiabilities)}</span>
              </div>

              <div className="font-bold text-slate-900 bg-slate-100 px-3 py-2 rounded-lg mt-3">
                MTAJI (EQUITY)
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>3010 — Mtaji wa Mmiliki / Wanahisa</span>
                <span className="font-mono">{formatTZS(report.balanceSheet.ownerCapital3010)}</span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>3020 — Faida Iliyobakizwa</span>
                <span className="font-mono">
                  {formatTZS(report.balanceSheet.retainedEarnings3020)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>Faida / (Hasara) Hadi Sasa</span>
                <span className="font-mono">
                  {formatTZS(report.balanceSheet.currentYearNetProfit)}
                </span>
              </div>
              <div className="flex justify-between px-3 py-1 border-b border-slate-100">
                <span>3030 — Uchukuaji wa Mmiliki (Drawings)</span>
                <span className="font-mono text-rose-700">
                  -{formatTZS(report.balanceSheet.drawings3030)}
                </span>
              </div>
              <div className="flex justify-between px-4 py-3 font-bold bg-emerald-800 text-white rounded-xl mt-3">
                <span>JUMLA YA MADENI + MTAJI</span>
                <span className="font-mono text-amber-300">
                  {formatTZS(report.balanceSheet.totalLiabilitiesAndEquity)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: CASH FLOW STATEMENT */}
      {tab === 'cash_flow' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-2.5 text-sm">
          <div className="border-b border-slate-200 pb-3 mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Taarifa ya Mtiririko wa Fedha (Cash Flow Statement)
              </h3>
              <p className="text-xs text-slate-500">
                {report.periodLabel} · Njia ya moja kwa moja (Direct Method)
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
              {report.cashFlow.reconciledToCashBook
                ? 'Imeoana na Kitabu cha Fedha ✓'
                : 'Kagua Ulinganifu'}
            </span>
          </div>

          <div className="font-bold text-slate-900 bg-slate-100 px-3 py-1.5 rounded-lg">
            A. Shughuli za Uendeshaji (Operating Activities)
          </div>
          <div className="flex justify-between px-3 py-1 border-b border-slate-100">
            <span>Riba, Adhabu &amp; Ada Zilizopokelewa</span>
            <span className="font-mono text-emerald-700">
              {formatTZS(report.cashFlow.interestAndFeesReceived)}
            </span>
          </div>
          <div className="flex justify-between px-3 py-1 border-b border-slate-100">
            <span>Mtaji wa Mikopo Uliorudishwa</span>
            <span className="font-mono text-emerald-700">
              {formatTZS(report.cashFlow.principalRecovered)}
            </span>
          </div>
          <div className="flex justify-between px-3 py-1 border-b border-slate-100">
            <span>Mikopo Iliyotolewa kwa Wateja</span>
            <span className="font-mono text-rose-700">
              -{formatTZS(report.cashFlow.loansDisbursed)}
            </span>
          </div>
          <div className="flex justify-between px-3 py-1 border-b border-slate-100">
            <span>Mishahara Iliyolipwa</span>
            <span className="font-mono text-rose-700">
              -{formatTZS(report.cashFlow.salariesPaid)}
            </span>
          </div>
          <div className="flex justify-between px-3 py-1 border-b border-slate-100">
            <span>Matumizi ya Ofisi &amp; Mengine Yaliyolipwa</span>
            <span className="font-mono text-rose-700">
              -{formatTZS(report.cashFlow.expensesPaid)}
            </span>
          </div>
          <div className="flex justify-between px-3 py-1 border-b border-slate-100">
            <span>Malipo ya Kodi (VAT)</span>
            <span className="font-mono text-rose-700">
              -{formatTZS(report.cashFlow.taxesPaid)}
            </span>
          </div>
          {report.cashFlow.otherOperatingNet !== 0 && (
            <div className="flex justify-between px-3 py-1 border-b border-slate-100">
              <span>Mengineyo ya Uendeshaji</span>
              <span className="font-mono">{formatTZS(report.cashFlow.otherOperatingNet)}</span>
            </div>
          )}
          <div className="flex justify-between px-3 py-1.5 font-bold bg-slate-50 rounded">
            <span>Mtiririko Halisi wa Uendeshaji</span>
            <span className="font-mono">{formatTZS(report.cashFlow.netOperating)}</span>
          </div>

          <div className="font-bold text-slate-900 bg-slate-100 px-3 py-1.5 rounded-lg mt-3">
            B. Shughuli za Uwekezaji (Investing Activities)
          </div>
          <div className="flex justify-between px-3 py-1 border-b border-slate-100">
            <span>Ununuzi / Uuzaji wa Mali za Kudumu</span>
            <span className="font-mono">{formatTZS(report.cashFlow.fixedAssetsNet)}</span>
          </div>

          <div className="font-bold text-slate-900 bg-slate-100 px-3 py-1.5 rounded-lg mt-3">
            C. Shughuli za Ufadhili (Financing Activities)
          </div>
          <div className="flex justify-between px-3 py-1 border-b border-slate-100">
            <span>Mtaji / Mikopo ya Nje (Net)</span>
            <span className="font-mono">{formatTZS(report.cashFlow.capitalAndBorrowingsNet)}</span>
          </div>
          <div className="flex justify-between px-3 py-1 border-b border-slate-100">
            <span>Uchukuaji wa Mmiliki (Drawings)</span>
            <span className="font-mono text-rose-700">
              -{formatTZS(report.cashFlow.drawingsPaid)}
            </span>
          </div>

          <div className="pt-3 space-y-2">
            <div className="flex justify-between px-3 py-1.5 font-semibold border border-slate-200 rounded-lg">
              <span>Mabadiliko Halisi ya Fedha (Net Cash Change)</span>
              <span className="font-mono">{formatTZS(report.cashFlow.netCashChange)}</span>
            </div>
            <div className="flex justify-between px-3 py-1.5 text-slate-700">
              <span>Salio la Fedha Mwanzo wa Kipindi</span>
              <span className="font-mono">{formatTZS(report.cashFlow.openingCash)}</span>
            </div>
            <div className="flex justify-between px-4 py-3 font-bold text-base bg-slate-900 text-white rounded-xl">
              <span>SALIO LA FEDHA MWISHO WA KIPINDI</span>
              <span className="font-mono text-amber-300">
                {formatTZS(report.cashFlow.closingCash)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 9: LOAN AGING & PROVISIONING */}
      {tab === 'aging' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {report.loanAging.buckets.map((b) => (
              <div
                key={b.key}
                className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm"
              >
                <div className="text-[11px] font-semibold text-slate-500">{b.label}</div>
                <div className="text-base font-bold text-slate-900 mt-1">
                  {formatTZS(b.principalOutstanding)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Mikopo: {b.count} · Akiba ({b.provisionRatePct}%): {formatTZS(b.provisionAmount)}
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Jedwali la Umri wa Madeni ya Mikopo (Loan Aging &amp; Provisions)
                </h3>
                <p className="text-xs text-slate-500">
                  PAR &gt; 30 siku: <strong>{report.loanAging.par30Pct.toFixed(1)}%</strong> ·
                  Akiba ya Hasara (Estimated Provision):{' '}
                  <strong>{formatTZS(report.loanAging.totalProvision)}</strong>
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-900 text-white">
                  <tr>
                    <th className="px-3 py-2.5">Mteja</th>
                    <th className="px-3 py-2.5">Aina ya Mkopo</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Mwisho</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Siku</th>
                    <th className="px-3 py-2.5">Kundi</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Mtaji Salio</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Jumla Salio</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Akiba (TZS)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.loanAging.rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        Hakuna mikopo hai inayodaiwa kwa sasa.
                      </td>
                    </tr>
                  ) : (
                    report.loanAging.rows.map((r) => (
                      <tr key={r.loanId} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {r.customerName}
                          <div className="text-[10px] text-slate-500">{r.customerPhone}</div>
                        </td>
                        <td className="px-3 py-2 text-slate-700">{r.loanTypeName}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDateSW(r.endDate)}</td>
                        <td className="px-3 py-2 text-center font-semibold">
                          {r.daysOverdue > 0 ? (
                            <span className="text-rose-700">{r.daysOverdue}</span>
                          ) : (
                            <span className="text-emerald-700">0</span>
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              r.bucket === 'current'
                                ? 'bg-emerald-50 text-emerald-700'
                                : r.bucket === '1_30'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {r.bucketLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono whitespace-nowrap">
                          {formatTZS(r.principalOutstanding)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono whitespace-nowrap">
                          {formatTZS(r.totalOutstanding)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-amber-800 whitespace-nowrap">
                          {formatTZS(r.provisionAmount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 10: OPENING BALANCES & MANUAL JOURNAL */}
      {tab === 'setup' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Opening Balances */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                1. Salio la Kufungulia Vitabu (Opening Balances)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Weka mtaji wa awali, salio la fedha, mali za kudumu, na madeni ya kufungulia
                mwaka. Sheet zote zitasasishwa moja kwa moja.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Tarehe ya Kufungulia
                </label>
                <input
                  type="date"
                  value={accountingStore.openingBalances.asOfDate}
                  onChange={(e) => handleUpdateOpening('asOfDate', e.target.value)}
                  className="w-full h-9 rounded-lg border border-slate-300 px-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Akaunti Kuu ya Utoaji wa Mikopo
                </label>
                <select
                  value={accountingStore.disbursementMethod}
                  onChange={(e) =>
                    persistStore({
                      ...accountingStore,
                      disbursementMethod: e.target.value as TraPaymentMethod,
                    })
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 px-2.5 bg-white"
                >
                  <option value="bank">1020 — Benki (Bank)</option>
                  <option value="cash">1010 — Fedha Taslimu (Cash)</option>
                  <option value="mobile_money">1030 — Mitandao ya Simu</option>
                </select>
              </div>

              {(
                [
                  ['cash1010', '1010 · Fedha Taslimu (Cash)'],
                  ['bank1020', '1020 · Akaunti ya Benki'],
                  ['mobileMoney1030', '1030 · Mitandao ya Simu'],
                  ['loansReceivable1200', '1200 · Mikopo ya Awali (Principal)'],
                  ['fixedAssets1500', '1500 · Mali za Kudumu (Vifaa/Samani)'],
                  ['accDepreciation1510', '1510 · Uchakavu Uliokusanyika'],
                  ['payables2110', '2110 · Madeni ya Awali (Payables)'],
                  ['borrowings2300', '2300 · Mikopo ya Benki / Wawekezaji'],
                  ['ownerCapital3010', '3010 · Mtaji wa Mmiliki / Wanahisa'],
                  ['retainedEarnings3020', '3020 · Faida Iliyobakizwa'],
                ] as [keyof OpeningBalances, string][]
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="block font-semibold text-slate-600 mb-1">{label}</label>
                  <input
                    type="number"
                    min={0}
                    value={accountingStore.openingBalances[field] || ''}
                    placeholder="0"
                    onChange={(e) => handleUpdateOpening(field, e.target.value)}
                    className="w-full h-9 rounded-lg border border-slate-300 px-2.5 font-mono"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Manual Double-Entry Journal */}
          <div className="space-y-4">
            <form
              onSubmit={handleAddManualJournal}
              className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3"
            >
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  2. Ongeza Ingizo la Mwongozo (Manual Journal Entry)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Rekodi mtaji wa ziada, ununuzi wa mali za kudumu, mikopo ya benki, uchukuaji wa
                  mmiliki au marekebisho ya kihasibu.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_MANUAL_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setMjDebit(p.debit);
                      setMjCredit(p.credit);
                      setMjSection(p.section);
                      setMjDesc(p.desc);
                    }}
                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-[11px] font-medium text-slate-700 cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Tarehe</label>
                  <input
                    type="date"
                    value={mjDate}
                    onChange={(e) => setMjDate(e.target.value)}
                    className="w-full h-9 rounded-lg border border-slate-300 px-2.5"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Rejea / Vocha</label>
                  <input
                    type="text"
                    value={mjRef}
                    onChange={(e) => setMjRef(e.target.value)}
                    placeholder="Mf. JV-001"
                    className="w-full h-9 rounded-lg border border-slate-300 px-2.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    Akaunti ya DEBIT (Dr)
                  </label>
                  <select
                    value={mjDebit}
                    onChange={(e) => setMjDebit(e.target.value)}
                    className="w-full h-9 rounded-lg border border-slate-300 px-2 bg-white"
                  >
                    {CHART_OF_ACCOUNTS.map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    Akaunti ya CREDIT (Cr)
                  </label>
                  <select
                    value={mjCredit}
                    onChange={(e) => setMjCredit(e.target.value)}
                    className="w-full h-9 rounded-lg border border-slate-300 px-2 bg-white"
                  >
                    {CHART_OF_ACCOUNTS.map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Kiasi (TZS)</label>
                  <input
                    type="number"
                    min={1}
                    value={mjAmount}
                    onChange={(e) => setMjAmount(e.target.value)}
                    placeholder="Mf. 500000"
                    className="w-full h-9 rounded-lg border border-slate-300 px-2.5 font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    Kundi la Mtiririko wa Fedha
                  </label>
                  <select
                    value={mjSection}
                    onChange={(e) =>
                      setMjSection(e.target.value as 'operating' | 'investing' | 'financing')
                    }
                    className="w-full h-9 rounded-lg border border-slate-300 px-2 bg-white"
                  >
                    <option value="operating">Uendeshaji (Operating)</option>
                    <option value="investing">Uwekezaji (Investing)</option>
                    <option value="financing">Ufadhili (Financing)</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-600 mb-1">Maelezo</label>
                  <input
                    type="text"
                    value={mjDesc}
                    onChange={(e) => setMjDesc(e.target.value)}
                    placeholder="Maelezo mafupi ya muamala huu..."
                    className="w-full h-9 rounded-lg border border-slate-300 px-2.5"
                    required
                  />
                </div>
              </div>

              {mjError && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {mjError}
                </div>
              )}

              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Hifadhi Ingizo</span>
              </button>
            </form>

            {/* Saved Manual Entries List */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 font-bold text-sm text-slate-900">
                Maingizo ya Mwongozo Yaliyohifadhiwa ({accountingStore.manualEntries.length})
              </div>
              {accountingStore.manualEntries.length === 0 ? (
                <div className="p-5 text-xs text-slate-500 text-center">
                  Bado hakuna maingizo ya mwongozo.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {accountingStore.manualEntries.map((m) => (
                    <div
                      key={m.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {m.description}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatDateSW(m.date)} · {m.reference} · Dr {m.debitAccountCode} / Cr{' '}
                          {m.creditAccountCode}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-slate-900">
                          {formatTZS(m.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteManualJournal(m.id)}
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                          title="Futa ingizo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
