import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  Receipt,
  Save,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { CompanySettings, Loan, Repayment } from '../types';
import { formatDateSW, formatTZS, todayISO } from '../utils/finance';
import {
  calculateMonthlyPaye,
  calculateWhtAmount,
  computeTraReport,
  downloadTraCsvReport,
  getTraPeriodBounds,
  loadTraStore,
  saveTraStore,
  TRA_EXPENSE_CATEGORIES,
  TRA_FILING_STATUS_LABELS,
  TRA_RETURN_TYPE_LABELS,
  TRA_SDL_RATE,
  TRA_VAT_RATE,
  TRA_WHT_CATEGORY_META,
  TraFilingRecord,
  TraFilingStatus,
  TraPeriodMode,
  TraReturnType,
  TraStoreState,
  TraWhtCategory,
} from '../utils/traTax';
import { downloadTraReturnPdf } from '../services/traPdf';

interface TraReturnsViewProps {
  repayments: Repayment[];
  loans: Loan[];
  company: CompanySettings;
}

type TraSubTab = 'summary' | 'expenses' | 'payroll' | 'wht' | 'vat' | 'profile';

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

const MONTH_OPTIONS = [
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

export const TraReturnsView: React.FC<TraReturnsViewProps> = ({
  repayments,
  loans,
  company,
}) => {
  const today = todayISO();
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();
  const currentMonth = today.slice(0, 7);

  const [store, setStore] = useState<TraStoreState>(() => loadTraStore(company));
  const [subTab, setSubTab] = useState<TraSubTab>('summary');
  const [periodMode, setPeriodMode] = useState<TraPeriodMode>('month');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(
    (Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4,
  );
  const [customStart, setCustomStart] = useState<string>(`${currentYear}-01-01`);
  const [customEnd, setCustomEnd] = useState<string>(today);
  const [includePayrollInDeductions, setIncludePayrollInDeductions] = useState<boolean>(true);
  const [notice, setNotice] = useState<string>('');
  const [exportError, setExportError] = useState<string>('');
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);

  // Expense form state
  const [expDate, setExpDate] = useState<string>(today);
  const [expCategory, setExpCategory] = useState<string>(TRA_EXPENSE_CATEGORIES[0]);
  const [expDescription, setExpDescription] = useState<string>('');
  const [expReceiptRef, setExpReceiptRef] = useState<string>('');
  const [expAmount, setExpAmount] = useState<string>('');
  const [expAllowable, setExpAllowable] = useState<boolean>(true);

  // Payroll form state
  const [payMonth, setPayMonth] = useState<string>(currentMonth);
  const [payName, setPayName] = useState<string>('');
  const [payTin, setPayTin] = useState<string>('');
  const [payGross, setPayGross] = useState<string>('');
  const [paySecondary, setPaySecondary] = useState<boolean>(false);

  // WHT form state
  const [whtDate, setWhtDate] = useState<string>(today);
  const [whtPayee, setWhtPayee] = useState<string>('');
  const [whtTin, setWhtTin] = useState<string>('');
  const [whtCategory, setWhtCategory] = useState<TraWhtCategory>('rent_10');
  const [whtGross, setWhtGross] = useState<string>('');
  const [whtNotes, setWhtNotes] = useState<string>('');

  // Save filing form state
  const [filingType, setFilingType] = useState<TraReturnType>('combined_summary');
  const [filingControlNo, setFilingControlNo] = useState<string>('');
  const [filingNotes, setFilingNotes] = useState<string>('');

  useEffect(() => {
    saveTraStore(store);
  }, [store]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const period = useMemo(
    () =>
      getTraPeriodBounds({
        mode: periodMode,
        month: selectedMonth,
        year: selectedYear,
        quarter: selectedQuarter,
        customStart,
        customEnd,
        financialYearEndMonth: store.profile.financialYearEndMonth,
      }),
    [
      periodMode,
      selectedMonth,
      selectedYear,
      selectedQuarter,
      customStart,
      customEnd,
      store.profile.financialYearEndMonth,
    ],
  );

  const comp = useMemo(
    () =>
      computeTraReport({
        repayments,
        loans,
        state: store,
        period,
        includePayrollInDeductions,
      }),
    [repayments, loans, store, period, includePayrollInDeductions],
  );

  const activeVatKey = periodMode === 'month' ? selectedMonth : currentMonth;
  const currentVatAdj = store.vatAdjustments[activeVatKey] || {
    periodKey: activeVatKey,
    taxableFeeIncome: 0,
    inputVatClaimable: 0,
  };

  const handleUpdateProfile = (patch: Partial<TraStoreState['profile']>) => {
    setStore((prev) => ({
      ...prev,
      profile: { ...prev.profile, ...patch },
    }));
  };

  const handleUpdateVatAdj = (patch: { taxableFeeIncome?: number; inputVatClaimable?: number }) => {
    setStore((prev) => {
      const existing = prev.vatAdjustments[activeVatKey] || {
        periodKey: activeVatKey,
        taxableFeeIncome: 0,
        inputVatClaimable: 0,
      };
      return {
        ...prev,
        vatAdjustments: {
          ...prev.vatAdjustments,
          [activeVatKey]: {
            ...existing,
            ...patch,
          },
        },
      };
    });
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Math.round(Number(expAmount) || 0);
    if (amount <= 0) {
      setExportError('Weka kiasi sahihi cha gharama kinachozidi sifuri.');
      return;
    }
    setExportError('');
    setStore((prev) => ({
      ...prev,
      expenses: [
        {
          id: makeLocalId('exp'),
          date: expDate || today,
          category: expCategory,
          description: expDescription.trim(),
          receiptRef: expReceiptRef.trim(),
          amount,
          allowable: expAllowable,
        },
        ...prev.expenses,
      ],
    }));
    setExpDescription('');
    setExpReceiptRef('');
    setExpAmount('');
    setNotice(`Gharama ya ${formatTZS(amount)} imeongezwa kwenye hesabu za TRA.`);
  };

  const handleDeleteExpense = (id: string) => {
    setStore((prev) => ({ ...prev, expenses: prev.expenses.filter((x) => x.id !== id) }));
  };

  const handleAddPayroll = (e: React.FormEvent) => {
    e.preventDefault();
    const grossSalary = Math.round(Number(payGross) || 0);
    if (!payName.trim()) {
      setExportError('Weka jina la mfanyakazi.');
      return;
    }
    if (grossSalary <= 0) {
      setExportError('Weka mshahara ghafi unaozidi sifuri.');
      return;
    }
    setExportError('');
    setStore((prev) => ({
      ...prev,
      payroll: [
        {
          id: makeLocalId('pay'),
          periodMonth: payMonth || currentMonth,
          employeeName: payName.trim(),
          tinOrId: payTin.trim(),
          grossSalary,
          secondaryEmployment: paySecondary,
        },
        ...prev.payroll,
      ],
    }));
    setPayName('');
    setPayTin('');
    setPayGross('');
    setPaySecondary(false);
    setNotice('Mfanyakazi ameongezwa kwenye jedwali la PAYE & SDL.');
  };

  const handleDeletePayroll = (id: string) => {
    setStore((prev) => ({ ...prev, payroll: prev.payroll.filter((x) => x.id !== id) }));
  };

  const handleAddWht = (e: React.FormEvent) => {
    e.preventDefault();
    const grossAmount = Math.round(Number(whtGross) || 0);
    if (!whtPayee.trim()) {
      setExportError('Weka jina la mlipwaji.');
      return;
    }
    if (grossAmount <= 0) {
      setExportError('Weka kiasi ghafi kinachozidi sifuri.');
      return;
    }
    setExportError('');
    setStore((prev) => ({
      ...prev,
      whtEntries: [
        {
          id: makeLocalId('wht'),
          date: whtDate || today,
          payeeName: whtPayee.trim(),
          payeeTin: whtTin.trim(),
          category: whtCategory,
          grossAmount,
          notes: whtNotes.trim(),
        },
        ...prev.whtEntries,
      ],
    }));
    setWhtPayee('');
    setWhtTin('');
    setWhtGross('');
    setWhtNotes('');
    setNotice('Malipo ya Kodi ya Zuio (WHT) yamehifadhiwa.');
  };

  const handleDeleteWht = (id: string) => {
    setStore((prev) => ({ ...prev, whtEntries: prev.whtEntries.filter((x) => x.id !== id) }));
  };

  const handleSaveFilingSnapshot = () => {
    const amountByType: Record<TraReturnType, number> = {
      combined_summary: comp.estimatedIncomeTaxDue + comp.totalMonthlyStatutoryDue,
      cit_provisional: comp.quarterlyInstalmentEstimate,
      cit_final: comp.estimatedIncomeTaxDue,
      paye_sdl: comp.payeTotal + comp.sdlTotal,
      wht: comp.whtTotal,
      vat: comp.netVatPayable,
    };
    const dueByType: Record<TraReturnType, string> = {
      combined_summary: comp.period.nextPayeSdlWhtDueDate,
      cit_provisional: comp.period.citReturnDueDate,
      cit_final: comp.period.citReturnDueDate,
      paye_sdl: comp.period.nextPayeSdlWhtDueDate,
      wht: comp.period.nextPayeSdlWhtDueDate,
      vat: comp.period.nextVatDueDate,
    };
    const rec: TraFilingRecord = {
      id: makeLocalId('fil'),
      returnType: filingType,
      periodLabel: comp.period.label,
      dueDate: dueByType[filingType],
      amountDue: amountByType[filingType],
      status: filingControlNo.trim() ? 'filed' : 'draft',
      controlNumber: filingControlNo.trim(),
      filedDate: filingControlNo.trim() ? today : '',
      notes: filingNotes.trim(),
      createdAt: today,
    };
    setStore((prev) => ({ ...prev, filings: [rec, ...prev.filings] }));
    setFilingControlNo('');
    setFilingNotes('');
    setNotice(`Kumbukumbu ya "${TRA_RETURN_TYPE_LABELS[filingType]}" imehifadhiwa.`);
  };

  const handleUpdateFilingStatus = (id: string, status: TraFilingStatus) => {
    setStore((prev) => ({
      ...prev,
      filings: prev.filings.map((f) =>
        f.id === id
          ? {
              ...f,
              status,
              filedDate: status !== 'draft' && !f.filedDate ? today : f.filedDate,
            }
          : f,
      ),
    }));
  };

  const handleDeleteFiling = (id: string) => {
    setStore((prev) => ({ ...prev, filings: prev.filings.filter((f) => f.id !== id) }));
  };

  const handleDownloadPdf = async (type: TraReturnType = filingType) => {
    setIsExportingPdf(true);
    setExportError('');
    try {
      await downloadTraReturnPdf({
        company,
        profile: store.profile,
        computation: comp,
        returnType: type,
        controlNumber: filingControlNo.trim() || undefined,
      });
      setNotice(`Faili la PDF la ${TRA_RETURN_TYPE_LABELS[type]} limepakuliwa.`);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Imeshindwa kutengeneza PDF ya TRA.',
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadCsv = () => {
    try {
      downloadTraCsvReport(company, store.profile, comp);
      setNotice('Faili la Excel/CSV la TRA limepakuliwa.');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Imeshindwa kupakua CSV.');
    }
  };

  const yearOptions = useMemo(() => {
    const out: number[] = [];
    for (let y = currentYear + 1; y >= currentYear - 5; y--) out.push(y);
    return out;
  }, [currentYear]);

  const subTabs: { id: TraSubTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'summary', label: 'Muhtasari & CIT', icon: FileSpreadsheet },
    { id: 'expenses', label: `Gharama (${comp.filteredExpenses.length})`, icon: Wallet },
    { id: 'payroll', label: `PAYE & SDL (${comp.filteredPayroll.length})`, icon: Users },
    { id: 'wht', label: `WHT (${comp.filteredWht.length})`, icon: Receipt },
    { id: 'vat', label: 'VAT (18%)', icon: ShieldCheck },
    { id: 'profile', label: `TIN & Kumbukumbu (${store.filings.length})`, icon: Building2 },
  ];

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Period selector + Exports */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Maandalizi ya Ripoti & Return za TRA
              </h2>
            </div>
            <p className="text-xs text-slate-600">
              Inavuta moja kwa moja mapato ya <strong>Riba</strong> na <strong>Adhabu</strong> kutoka kwenye marejesho ya mikopo (mtaji hauna kodi). Viwango vya TRA 2025/2026: CIT 30%, AMT 1%, PAYE, SDL 3.5%, WHT & VAT 18%.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Pakua CSV (Excel)</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf('combined_summary')}
              disabled={isExportingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{isExportingPdf ? 'Inatengeneza...' : 'Pakua PDF ya TRA'}</span>
            </button>
          </div>
        </div>

        {/* Period controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-100">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Aina ya Kipindi
            </label>
            <select
              value={periodMode}
              onChange={(e) => setPeriodMode(e.target.value as TraPeriodMode)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="month">Kila Mwezi (PAYE/SDL/WHT/VAT)</option>
              <option value="quarter">Robo Mwaka (Provisional CIT)</option>
              <option value="year">Mwaka Mzima (Final CIT Return)</option>
              <option value="custom">Tarehe Maalum</option>
            </select>
          </div>

          {periodMode === 'month' && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Chagua Mwezi
              </label>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
          )}

          {(periodMode === 'quarter' || periodMode === 'year') && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Mwaka wa Kodi
              </label>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}

          {periodMode === 'quarter' && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Robo Mwaka
              </label>
              <select
                value={selectedQuarter}
                onChange={(e) => setSelectedQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value={1}>Q1 (Jan – Mac)</option>
                <option value={2}>Q2 (Apr – Jun)</option>
                <option value={3}>Q3 (Jul – Sep)</option>
                <option value={4}>Q4 (Okt – Des)</option>
              </select>
            </div>
          )}

          {periodMode === 'custom' && (
            <>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Kuanzia Tarehe
                </label>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Hadi Tarehe
                </label>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </>
          )}

          <div className="sm:col-span-2 lg:col-span-2 flex items-end">
            <div className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-600">
                Kipindi: <strong className="text-slate-900">{comp.period.label}</strong>
              </span>
              <span className="font-mono-num text-[11px] text-slate-500">
                TIN: {store.profile.tin || 'Haijawekwa'}
              </span>
            </div>
          </div>
        </div>

        {(notice || exportError) && (
          <div
            className={`px-3.5 py-2.5 rounded-lg text-xs border ${
              exportError
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {exportError || notice}
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Mapato Yanayotozwa Kodi (Riba + Adhabu + Ada)
          </div>
          <div className="text-xl font-bold font-mono-num text-slate-900 mt-1">
            {formatTZS(comp.grossTaxableRevenue)}
          </div>
          <div className="text-[11px] text-emerald-700 mt-1">
            Riba {formatTZS(comp.interestEarned)} · Adhabu {formatTZS(comp.penaltyEarned)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Faida / Hasara Kabla ya Kodi
          </div>
          <div
            className={`text-xl font-bold font-mono-num mt-1 ${
              comp.netTaxableProfit < 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formatTZS(comp.netTaxableProfit)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Gharama zinazokatwa: {formatTZS(comp.totalDeductibleExpenses)}
          </div>
        </div>

        <div className="bg-white border border-amber-200 bg-amber-50/40 rounded-xl p-4">
          <div className="text-xs font-medium text-amber-900">
            Kadirio la CIT ({store.profile.taxRegime === 'amt_loss_1pct' ? 'CIT/AMT 1%' : '30%'})
          </div>
          <div className="text-xl font-bold font-mono-num text-amber-900 mt-1">
            {formatTZS(comp.estimatedIncomeTaxDue)}
          </div>
          <div className="text-[11px] text-amber-800 mt-1">
            Awamu 1/4: {formatTZS(comp.quarterlyInstalmentEstimate)}
          </div>
        </div>

        <div className="bg-white border border-emerald-200 bg-emerald-50/40 rounded-xl p-4">
          <div className="text-xs font-medium text-emerald-900">
            Kodi za Kila Mwezi (PAYE + SDL + WHT + VAT)
          </div>
          <div className="text-xl font-bold font-mono-num text-emerald-900 mt-1">
            {formatTZS(comp.totalMonthlyStatutoryDue)}
          </div>
          <div className="text-[11px] text-emerald-800 mt-1">
            Tarehe ya mwisho: {formatDateSW(comp.period.nextPayeSdlWhtDueDate)}
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex overflow-x-auto gap-1.5 pb-1">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* SUBTAB 1: SUMMARY & CIT */}
      {subTab === 'summary' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Jedwali la Mahesabu ya Kodi ya Mapato (CIT) & Mapato ya Mikopo
              </h3>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePayrollInDeductions}
                  onChange={(e) => setIncludePayrollInDeductions(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700"
                />
                <span>Jumlisha mishahara & SDL kama gharama</span>
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Kipengele</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Kiasi (TZS)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">
                      Riba Iliyopokelewa (Interest Earned · Risiti {comp.repaymentsCount})
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-slate-900">
                      {formatTZS(comp.interestEarned)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">
                      Adhabu Zilizopokelewa (Penalties)
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-slate-900">
                      {formatTZS(comp.penaltyEarned)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">
                      Ada Zingine Zinazotozwa Kodi/VAT
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-slate-900">
                      {formatTZS(comp.taxableFeeIncome)}
                    </td>
                  </tr>
                  <tr className="bg-emerald-50/70">
                    <td className="px-4 py-2.5 font-bold text-emerald-950">
                      Jumla ya Mapato Yanayotozwa Kodi
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-bold text-emerald-950">
                      {formatTZS(comp.grossTaxableRevenue)}
                    </td>
                  </tr>
                  <tr className="bg-slate-50/60">
                    <td className="px-4 py-2 text-slate-500">
                      Rejesho la Mtaji (Principal Recovered — <strong>HAITOZWI KODI</strong>)
                    </td>
                    <td className="px-4 py-2 text-right font-mono-num text-slate-500">
                      {formatTZS(comp.principalRecovered)}
                    </td>
                  </tr>
                  <tr className="bg-slate-50/60">
                    <td className="px-4 py-2 text-slate-500">
                      Mikopo Iliyotolewa Kipindi Hiki ({comp.loansDisbursedCount} mikopo)
                    </td>
                    <td className="px-4 py-2 text-right font-mono-num text-slate-500">
                      {formatTZS(comp.totalDisbursedPrincipal)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">
                      (-) Gharama za Uendeshaji Zinazokubalika TRA
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-red-700">
                      -{formatTZS(comp.allowableExpenses)}
                    </td>
                  </tr>
                  {includePayrollInDeductions && (
                    <tr>
                      <td className="px-4 py-2.5 text-slate-700">
                        (-) Mishahara Ghafi ({formatTZS(comp.grossPayrollSalaries)}) + SDL ({formatTZS(comp.sdlTotal)})
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num text-red-700">
                        -{formatTZS(comp.employerPayrollCost)}
                      </td>
                    </tr>
                  )}
                  <tr className="bg-slate-100/80">
                    <td className="px-4 py-2.5 font-bold text-slate-900">
                      Faida / (Hasara) Kabla ya Kodi
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono-num font-bold ${
                        comp.netTaxableProfit < 0 ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {formatTZS(comp.netTaxableProfit)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">Kodi ya Makampuni (CIT 30%)</td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-slate-900">
                      {formatTZS(comp.corporateTax30)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">
                      Alternative Minimum Tax (AMT 1% · Kwa hasara ya miaka 3 mfululizo)
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-slate-700">
                      {formatTZS(comp.amtTax1Pct)}
                    </td>
                  </tr>
                  <tr className="bg-amber-50">
                    <td className="px-4 py-3 font-bold text-amber-950">
                      Kadirio la Kodi ya Mapato Inayodaiwa
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num font-bold text-base text-amber-950">
                      {formatTZS(comp.estimatedIncomeTaxDue)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {comp.channelTotals.length > 0 && (
              <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/50">
                <h4 className="text-xs font-bold text-slate-800 mb-2">
                  Mgawanyo wa Makusanyo kwa Njia ya Malipo (Kwa Ulinganifu wa Benki / EFD)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {comp.channelTotals.map((ch) => (
                    <div
                      key={ch.method}
                      className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs"
                    >
                      <div className="font-semibold text-slate-800">{ch.method}</div>
                      <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                        {formatTZS(ch.total)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Riba/Adhabu: {formatTZS(ch.interestAndPenalty)} ({ch.count})
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right column: Deadlines & Save return */}
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                <CalendarClock className="w-4 h-4 text-emerald-700" />
                <span>Tarehe za Mwisho za TRA</span>
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div>
                    <div className="font-semibold text-slate-900">PAYE, SDL & WHT</div>
                    <div className="text-[11px] text-slate-500">Tarehe 7 ya mwezi unaofuata</div>
                  </div>
                  <div className="text-right font-mono-num">
                    <div className="font-bold text-slate-900">
                      {formatTZS(comp.payeTotal + comp.sdlTotal + comp.whtTotal)}
                    </div>
                    <div className="text-[11px] text-emerald-700">
                      {formatDateSW(comp.period.nextPayeSdlWhtDueDate)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div>
                    <div className="font-semibold text-slate-900">VAT (18%)</div>
                    <div className="text-[11px] text-slate-500">Tarehe 20 ya mwezi unaofuata</div>
                  </div>
                  <div className="text-right font-mono-num">
                    <div className="font-bold text-slate-900">{formatTZS(comp.netVatPayable)}</div>
                    <div className="text-[11px] text-emerald-700">
                      {formatDateSW(comp.period.nextVatDueDate)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div>
                    <div className="font-semibold text-slate-900">Return ya CIT (Mwaka)</div>
                    <div className="text-[11px] text-slate-500">Ndani ya miezi 6 baada ya mwaka</div>
                  </div>
                  <div className="text-right font-mono-num">
                    <div className="font-bold text-amber-800">
                      {formatTZS(comp.estimatedIncomeTaxDue)}
                    </div>
                    <div className="text-[11px] text-amber-700">
                      {formatDateSW(comp.period.citReturnDueDate)}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                <Save className="w-4 h-4 text-emerald-700" />
                <span>Hifadhi & Chapisha Return</span>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Aina ya Return
                </label>
                <select
                  value={filingType}
                  onChange={(e) => setFilingType(e.target.value as TraReturnType)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {(Object.keys(TRA_RETURN_TYPE_LABELS) as TraReturnType[]).map((k) => (
                    <option key={k} value={k}>
                      {TRA_RETURN_TYPE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Control / PRN Number (Hiari)
                </label>
                <input
                  type="text"
                  value={filingControlNo}
                  onChange={(e) => setFilingControlNo(e.target.value)}
                  placeholder="mf. 991234567890"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Maelezo / Kumbukumbu
                </label>
                <input
                  type="text"
                  value={filingNotes}
                  onChange={(e) => setFilingNotes(e.target.value)}
                  placeholder="mf. Imewasilishwa kupitia e-Filing"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleSaveFilingSnapshot}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Hifadhi</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadPdf(filingType)}
                  disabled={isExportingPdf}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>PDF Hii</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: EXPENSES */}
      {subTab === 'expenses' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddExpense}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Ongeza Gharama ya Uendeshaji (Inapunguza Faida Inayotozwa Kodi)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tarehe</label>
                <input
                  type="date"
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Aina ya Gharama</label>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {TRA_EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kiasi (TZS)</label>
                <input
                  type="number"
                  min={1}
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="mf. 150000"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Risiti / EFD No</label>
                <input
                  type="text"
                  value={expReceiptRef}
                  onChange={(e) => setExpReceiptRef(e.target.value)}
                  placeholder="EFD-001"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Maelezo</label>
                <input
                  type="text"
                  value={expDescription}
                  onChange={(e) => setExpDescription(e.target.value)}
                  placeholder="Maelezo mafupi"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={expAllowable}
                  onChange={(e) => setExpAllowable(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700"
                />
                <span>Gharama hii inakubalika kisheria kupunguzwa kwenye kodi (Allowable TRA Expense)</span>
              </label>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ongeza Gharama</span>
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900">
                Gharama za Kipindi: {comp.period.label}
              </span>
              <span className="font-mono-num font-bold text-emerald-800">
                Zinazokubalika: {formatTZS(comp.allowableExpenses)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5">Tarehe</th>
                    <th className="text-left px-4 py-2.5">Aina & Maelezo</th>
                    <th className="text-left px-4 py-2.5">Risiti/EFD</th>
                    <th className="text-left px-4 py-2.5">Hali ya TRA</th>
                    <th className="text-right px-4 py-2.5">Kiasi (TZS)</th>
                    <th className="text-right px-4 py-2.5">Hatua</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comp.filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Hakuna gharama zilizorekodiwa kwa kipindi hiki bado.
                      </td>
                    </tr>
                  ) : (
                    comp.filteredExpenses.map((e) => (
                      <tr key={e.id}>
                        <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">{e.date}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{e.category}</div>
                          {e.description && (
                            <div className="text-[11px] text-slate-500">{e.description}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono-num text-slate-600">
                          {e.receiptRef || '-'}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              e.allowable
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            {e.allowable ? 'Inakubalika' : 'Haikubaliki'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-slate-900">
                          {formatTZS(e.amount)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteExpense(e.id)}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                            aria-label="Futa gharama"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* SUBTAB 3: PAYE & SDL */}
      {subTab === 'payroll' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddPayroll}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Jedwali la Mishahara — PAYE (Tanzania Bara 2025/2026) & SDL (3.5%)
              </h3>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={store.profile.sdlApplicable}
                  onChange={(e) => handleUpdateProfile({ sdlApplicable: e.target.checked })}
                  className="rounded border-slate-300 text-emerald-700"
                />
                <span>Wafanyakazi 10+ (Kokotoa SDL 3.5%)</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mwezi</label>
                <input
                  type="month"
                  value={payMonth}
                  onChange={(e) => setPayMonth(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Jina la Mfanyakazi</label>
                <input
                  type="text"
                  value={payName}
                  onChange={(e) => setPayName(e.target.value)}
                  placeholder="Jina kamili"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">TIN / NIDA (Hiari)</label>
                <input
                  type="text"
                  value={payTin}
                  onChange={(e) => setPayTin(e.target.value)}
                  placeholder="123-456-789"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mshahara Ghafi (TZS)</label>
                <input
                  type="number"
                  min={1}
                  value={payGross}
                  onChange={(e) => setPayGross(e.target.value)}
                  placeholder="mf. 650000"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ongeza</span>
                </button>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={paySecondary}
                onChange={(e) => setPaySecondary(e.target.checked)}
                className="rounded border-slate-300 text-emerald-700"
              />
              <span>Ajira ya Pili (Secondary Employment — inakatwa 30% flat)</span>
            </label>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-900">
                PAYE: {formatTZS(comp.payeTotal)} · SDL: {formatTZS(comp.sdlTotal)}
              </span>
              <span className="text-slate-500">
                Mwisho wa kulipa: {formatDateSW(comp.period.nextPayeSdlWhtDueDate)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5">Mwezi</th>
                    <th className="text-left px-4 py-2.5">Mfanyakazi</th>
                    <th className="text-left px-4 py-2.5">TIN / NIDA</th>
                    <th className="text-right px-4 py-2.5">Mshahara Ghafi</th>
                    <th className="text-right px-4 py-2.5">PAYE</th>
                    <th className="text-right px-4 py-2.5">SDL (3.5%)</th>
                    <th className="text-right px-4 py-2.5">Hatua</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comp.filteredPayroll.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        Hakuna rekodi za mishahara kwa kipindi hiki bado.
                      </td>
                    </tr>
                  ) : (
                    comp.filteredPayroll.map((p) => {
                      const paye = calculateMonthlyPaye(p.grossSalary, p.secondaryEmployment);
                      const sdl = store.profile.sdlApplicable
                        ? Math.round(p.grossSalary * TRA_SDL_RATE)
                        : 0;
                      return (
                        <tr key={p.id}>
                          <td className="px-4 py-2.5 font-mono-num">{p.periodMonth}</td>
                          <td className="px-4 py-2.5 font-semibold text-slate-900">
                            {p.employeeName}
                            {p.secondaryEmployment && (
                              <span className="ml-1.5 text-[10px] font-medium text-amber-700">
                                (Ajira ya Pili)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono-num text-slate-600">
                            {p.tinOrId || '-'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-num">
                            {formatTZS(p.grossSalary)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-amber-800">
                            {formatTZS(paye)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-num text-slate-700">
                            {formatTZS(sdl)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeletePayroll(p.id)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                              aria-label="Futa mfanyakazi"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600">
              Viwango vya PAYE (kwa mwezi): 0 – 270,000 (0%) · 270,001 – 520,000 (8%) · 520,001 – 760,000 (20%) · 760,001 – 1,000,000 (25%) · Zaidi ya 1,000,000 (30%).
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: WHT */}
      {subTab === 'wht' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddWht}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Rekodi Malipo ya Kodi ya Zuio (Withholding Tax — WHT)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tarehe</label>
                <input
                  type="date"
                  value={whtDate}
                  onChange={(e) => setWhtDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mlipwaji</label>
                <input
                  type="text"
                  value={whtPayee}
                  onChange={(e) => setWhtPayee(e.target.value)}
                  placeholder="Jina la mwenye nyumba / kampuni"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">TIN ya Mlipwaji</label>
                <input
                  type="text"
                  value={whtTin}
                  onChange={(e) => setWhtTin(e.target.value)}
                  placeholder="100-200-300"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Aina ya Malipo</label>
                <select
                  value={whtCategory}
                  onChange={(e) => setWhtCategory(e.target.value as TraWhtCategory)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {(Object.keys(TRA_WHT_CATEGORY_META) as TraWhtCategory[]).map((k) => (
                    <option key={k} value={k}>
                      {TRA_WHT_CATEGORY_META[k].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kiasi Ghafi (TZS)</label>
                <input
                  type="number"
                  min={1}
                  value={whtGross}
                  onChange={(e) => setWhtGross(e.target.value)}
                  placeholder="mf. 500000"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                  required
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <input
                type="text"
                value={whtNotes}
                onChange={(e) => setWhtNotes(e.target.value)}
                placeholder="Maelezo ya ziada (hiari)"
                className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-600 font-mono-num">
                  WHT:{' '}
                  <strong className="text-amber-800">
                    {formatTZS(calculateWhtAmount(Number(whtGross) || 0, whtCategory))}
                  </strong>
                </span>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Hifadhi WHT</span>
                </button>
              </div>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900">
                Jumla ya WHT Kipindi Hiki: {formatTZS(comp.whtTotal)}
              </span>
              <span className="text-slate-500">
                Mwisho wa kulipa: {formatDateSW(comp.period.nextPayeSdlWhtDueDate)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5">Tarehe</th>
                    <th className="text-left px-4 py-2.5">Mlipwaji & TIN</th>
                    <th className="text-left px-4 py-2.5">Aina</th>
                    <th className="text-right px-4 py-2.5">Ghafi (TZS)</th>
                    <th className="text-right px-4 py-2.5">WHT (TZS)</th>
                    <th className="text-right px-4 py-2.5">Hatua</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comp.filteredWht.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Hakuna rekodi za WHT kwa kipindi hiki bado.
                      </td>
                    </tr>
                  ) : (
                    comp.filteredWht.map((w) => (
                      <tr key={w.id}>
                        <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">{w.date}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{w.payeeName}</div>
                          <div className="text-[11px] font-mono-num text-slate-500">
                            TIN: {w.payeeTin || '-'}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {TRA_WHT_CATEGORY_META[w.category]?.label || w.category}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num">
                          {formatTZS(w.grossAmount)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num font-bold text-amber-800">
                          {formatTZS(calculateWhtAmount(w.grossAmount, w.category))}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteWht(w.id)}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                            aria-label="Futa WHT"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* SUBTAB 5: VAT (18%) */}
      {subTab === 'vat' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 max-w-2xl">
              <h3 className="text-sm font-bold text-slate-900">
                Jedwali la VAT (18%) kwa Huduma za Mikopo (Microfinance)
              </h3>
              <p className="text-xs text-slate-600">
                Kwa mujibu wa Sheria ya VAT Tanzania, <strong>riba za mikopo ya kifedha zina msamaha wa VAT (Exempt)</strong>. Hata hivyo, ikiwa taasisi imesajiliwa VAT (mauzo ya ada zinazotozwa kodi yakizidi TZS 100M/mwaka), ingiza mapato ya ada zinazotozwa VAT hapa chini.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={store.profile.vatRegistered}
                onChange={(e) => handleUpdateProfile({ vatRegistered: e.target.checked })}
                className="rounded border-slate-300 text-emerald-700"
              />
              <span>Imesajiliwa VAT (VRN)</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs font-bold text-slate-800">
                Marekebisho ya VAT kwa Mwezi: {activeVatKey}
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Mapato ya Ada Zinazotozwa VAT (TZS) — tofauti na riba
                </label>
                <input
                  type="number"
                  min={0}
                  value={currentVatAdj.taxableFeeIncome || ''}
                  onChange={(e) =>
                    handleUpdateVatAdj({
                      taxableFeeIncome: Math.max(0, Math.round(Number(e.target.value) || 0)),
                    })
                  }
                  placeholder="0"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Input VAT Inayodaiwa (Kutoka Risiti za EFD za Ununuzi)
                </label>
                <input
                  type="number"
                  min={0}
                  value={currentVatAdj.inputVatClaimable || ''}
                  onChange={(e) =>
                    handleUpdateVatAdj({
                      inputVatClaimable: Math.max(0, Math.round(Number(e.target.value) || 0)),
                    })
                  }
                  placeholder="0"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Riba Iliyopokelewa (Msamaha / Exempt):</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatTZS(comp.interestEarned)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Ada Zinazotozwa VAT (Kipindi):</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatTZS(comp.taxableFeeIncome)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Output VAT ({Math.round(TRA_VAT_RATE * 100)}%):</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatTZS(comp.outputVat)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">(-) Input VAT:</span>
                <span className="font-mono-num font-semibold text-emerald-700">
                  -{formatTZS(comp.inputVatClaimable)}
                </span>
              </div>
              <div className="pt-2.5 border-t border-slate-200 flex justify-between items-center">
                <span className="font-bold text-slate-900">VAT Halisi Inayodaiwa:</span>
                <span className="font-mono-num font-bold text-lg text-emerald-800">
                  {formatTZS(comp.netVatPayable)}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                Mwisho wa kuwasilisha VAT Return: {formatDateSW(comp.period.nextVatDueDate)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 6: TAXPAYER PROFILE & FILING LOG */}
      {subTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Taarifa za Mlipakodi (TIN / VRN / Mipangilio ya TRA)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Namba ya TIN
                </label>
                <input
                  type="text"
                  value={store.profile.tin}
                  onChange={(e) => handleUpdateProfile({ tin: e.target.value })}
                  placeholder="mf. 123-456-789"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Namba ya VRN (Kama umesajiliwa VAT)
                </label>
                <input
                  type="text"
                  value={store.profile.vrn}
                  onChange={(e) => handleUpdateProfile({ vrn: e.target.value })}
                  placeholder="mf. 40-123456-A"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Ofisi / Mkoa wa Kodi (TRA)
                </label>
                <input
                  type="text"
                  value={store.profile.taxOfficeRegion}
                  onChange={(e) => handleUpdateProfile({ taxOfficeRegion: e.target.value })}
                  placeholder="TANDAHIMBA - MTWARA"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Mwisho wa Mwaka wa Fedha
                </label>
                <select
                  value={store.profile.financialYearEndMonth}
                  onChange={(e) =>
                    handleUpdateProfile({ financialYearEndMonth: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {MONTH_OPTIONS.map((m, idx) => (
                    <option key={m} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Mfumo wa Kodi ya Mapato
                </label>
                <select
                  value={store.profile.taxRegime}
                  onChange={(e) =>
                    handleUpdateProfile({
                      taxRegime: e.target.value as TraStoreState['profile']['taxRegime'],
                    })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="corporate_30">CIT ya Kawaida (30% ya Faida)</option>
                  <option value="amt_loss_1pct">
                    Hasara Miaka 3 Mfululizo (AMT 1% ya Mapato)
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Jina la Mwandaaji / Mhasibu
                </label>
                <input
                  type="text"
                  value={store.profile.preparerName}
                  onChange={(e) => handleUpdateProfile({ preparerName: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Namba ya Usajili wa CPA (Hiari)
                </label>
                <input
                  type="text"
                  value={store.profile.cpaNumber}
                  onChange={(e) => handleUpdateProfile({ cpaNumber: e.target.value })}
                  placeholder="mf. CPA (T) 1234"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Mipangilio hii inahifadhiwa moja kwa moja na itaonekana kwenye PDF na CSV zote za TRA.</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Kumbukumbu za Return Zilizohifadhiwa ({store.filings.length})
              </h3>
            </div>
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5">Return & Kipindi</th>
                    <th className="text-right px-4 py-2.5">Kiasi</th>
                    <th className="text-left px-4 py-2.5">Hali</th>
                    <th className="text-right px-4 py-2.5">Hatua</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {store.filings.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                        Bado haujahifadhi kumbukumbu yoyote ya return ya TRA.
                      </td>
                    </tr>
                  ) : (
                    store.filings.map((f) => (
                      <tr key={f.id}>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">
                            {TRA_RETURN_TYPE_LABELS[f.returnType]}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {f.periodLabel}
                            {f.controlNumber ? ` · PRN: ${f.controlNumber}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                          {formatTZS(f.amountDue)}
                        </td>
                        <td className="px-4 py-2.5">
                          <select
                            value={f.status}
                            onChange={(e) =>
                              handleUpdateFilingStatus(f.id, e.target.value as TraFilingStatus)
                            }
                            className={`px-2 py-1 text-[11px] font-semibold rounded border ${
                              f.status === 'paid'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : f.status === 'filed'
                                  ? 'bg-sky-50 text-sky-800 border-sky-200'
                                  : 'bg-slate-50 text-slate-700 border-slate-300'
                            }`}
                          >
                            {(Object.keys(TRA_FILING_STATUS_LABELS) as TraFilingStatus[]).map((s) => (
                              <option key={s} value={s}>
                                {TRA_FILING_STATUS_LABELS[s]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteFiling(f.id)}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                            aria-label="Futa kumbukumbu"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* Statutory disclaimer */}
      <div className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
        <strong>Angalizo Muhimu:</strong> Moduli hii inasaidia kuandaa rasimu na muhtasari wa ripoti za TRA kwa kutumia data halisi za mikopo na marejesho pamoja na viwango vya kodi vya 2025/2026. Hakiki hesabu hizi na Mhasibu/CPA kabla ya uwasilishaji rasmi kupitia lango la <strong>TRA e-Filing</strong>.
      </div>
    </div>
  );
};
