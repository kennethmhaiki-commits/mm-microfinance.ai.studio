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
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Landmark,
  Plus,
  Receipt,
  Scale,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { CompanySettings, Loan, Repayment, StaffAccount } from '../types';
import { formatTZS, getPaymentMethodLabel, isDateInRange, todayISO } from '../utils/finance';
import {
  calculateMonthlyPaye,
  classifyExpenseGroup,
  computeTraReport,
  downloadExpensesPnlCsv,
  ExpensesPnlExportSummary,
  getTraPeriodBounds,
  loadTraStore,
  OFFICE_EXPENSE_CATEGORIES,
  OTHER_EXPENSE_CATEGORIES,
  saveTraStore,
  TRA_SDL_RATE,
  TraExpenseGroup,
  TraPaymentMethod,
  TraPaymentStatus,
  TraPeriodMode,
  TraStoreState,
} from '../utils/traTax';
import { downloadExpensesPnlPdf } from '../services/expensesPdf';

interface OfficeExpensesViewProps {
  repayments: Repayment[];
  loans: Loan[];
  company: CompanySettings;
  staffAccounts: StaffAccount[];
  onOpenTraReturns: () => void;
}

type ExpensesSubTab = 'pnl' | 'payroll' | 'office' | 'vat' | 'other';

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

const PAYMENT_METHOD_OPTIONS: { value: TraPaymentMethod; label: string }[] = [
  { value: 'bank', label: 'Benki (NMB/CRDB/EXIM)' },
  { value: 'mobile_money', label: 'Simu (M-Pesa/Mixx/Airtel)' },
  { value: 'cash', label: 'Taslimu (Cash)' },
];

export const OfficeExpensesView: React.FC<OfficeExpensesViewProps> = ({
  repayments,
  loans,
  company,
  staffAccounts,
  onOpenTraReturns,
}) => {
  const today = todayISO();
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();
  const currentMonth = today.slice(0, 7);

  const [store, setStore] = useState<TraStoreState>(() => loadTraStore(company));
  const [subTab, setSubTab] = useState<ExpensesSubTab>('pnl');
  const [periodMode, setPeriodMode] = useState<TraPeriodMode>('month');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(
    (Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4,
  );
  const [customStart, setCustomStart] = useState<string>(`${currentYear}-01-01`);
  const [customEnd, setCustomEnd] = useState<string>(today);
  const [notice, setNotice] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);

  // Payroll form
  const [payMonth, setPayMonth] = useState<string>(currentMonth);
  const [payName, setPayName] = useState<string>('');
  const [payRole, setPayRole] = useState<string>('');
  const [payTin, setPayTin] = useState<string>('');
  const [payGross, setPayGross] = useState<string>('');
  const [payAllowances, setPayAllowances] = useState<string>('');
  const [payOtherDed, setPayOtherDed] = useState<string>('');
  const [paySecondary, setPaySecondary] = useState<boolean>(false);
  const [payMethod, setPayMethod] = useState<TraPaymentMethod>('bank');
  const [payStatus, setPayStatus] = useState<TraPaymentStatus>('paid');
  const [payRef, setPayRef] = useState<string>('');

  // Office / Other expense form
  const [expDate, setExpDate] = useState<string>(today);
  const [expCategory, setExpCategory] = useState<string>(OFFICE_EXPENSE_CATEGORIES[0]);
  const [expDescription, setExpDescription] = useState<string>('');
  const [expAmount, setExpAmount] = useState<string>('');
  const [expReceiptRef, setExpReceiptRef] = useState<string>('');
  const [expMethod, setExpMethod] = useState<TraPaymentMethod>('cash');
  const [expStatus, setExpStatus] = useState<TraPaymentStatus>('paid');
  const [expAllowable, setExpAllowable] = useState<boolean>(true);

  // VAT payment form
  const [vatMonth, setVatMonth] = useState<string>(currentMonth);
  const [vatDate, setVatDate] = useState<string>(today);
  const [vatDesc, setVatDesc] = useState<string>('');
  const [vatAmount, setVatAmount] = useState<string>('');
  const [vatControlNo, setVatControlNo] = useState<string>('');
  const [vatMethod, setVatMethod] = useState<TraPaymentMethod>('bank');
  const [vatStatus, setVatStatus] = useState<TraPaymentStatus>('paid');
  const [vatNotes, setVatNotes] = useState<string>('');

  useEffect(() => {
    saveTraStore(store);
  }, [store]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (subTab === 'office' && !OFFICE_EXPENSE_CATEGORIES.includes(expCategory)) {
      setExpCategory(OFFICE_EXPENSE_CATEGORIES[0]);
    } else if (subTab === 'other' && !OTHER_EXPENSE_CATEGORIES.includes(expCategory)) {
      setExpCategory(OTHER_EXPENSE_CATEGORIES[0]);
    }
  }, [subTab, expCategory]);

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

  const traComp = useMemo(
    () =>
      computeTraReport({
        repayments,
        loans,
        state: store,
        period,
        includePayrollInDeductions: true,
      }),
    [repayments, loans, store, period],
  );

  const summary = useMemo<ExpensesPnlExportSummary>(() => {
    const officeItems = traComp.filteredExpenses.filter(
      (e) => classifyExpenseGroup(e) === 'office',
    );
    const otherItems = traComp.filteredExpenses.filter(
      (e) => classifyExpenseGroup(e) === 'other',
    );
    const vatPaymentItems = (store.vatPayments || []).filter((v) =>
      isDateInRange(v.date || `${v.periodMonth}-01`, period.start, period.end),
    );

    const officeExpensesTotal = Math.round(officeItems.reduce((s, e) => s + (e.amount || 0), 0));
    const otherExpensesTotal = Math.round(otherItems.reduce((s, e) => s + (e.amount || 0), 0));
    const vatPaymentsTotal = Math.round(vatPaymentItems.reduce((s, v) => s + (v.amount || 0), 0));

    const payrollGrossWithAllowances = Math.round(
      traComp.filteredPayroll.reduce(
        (s, p) => s + (p.grossSalary || 0) + (p.allowances || 0),
        0,
      ),
    );
    const payrollTotalCost = payrollGrossWithAllowances + traComp.sdlTotal;
    const payrollPaidOut = Math.round(
      traComp.filteredPayroll
        .filter((p) => p.paymentStatus === 'paid')
        .reduce((s, p) => s + (p.grossSalary || 0) + (p.allowances || 0), 0),
    );

    const pendingPayroll = Math.round(
      traComp.filteredPayroll
        .filter((p) => p.paymentStatus !== 'paid')
        .reduce((s, p) => {
          const paye = calculateMonthlyPaye(p.grossSalary, p.secondaryEmployment);
          return s + Math.max(0, p.grossSalary + (p.allowances || 0) - paye - (p.otherDeductions || 0));
        }, 0),
    );
    const pendingOffice = Math.round(
      officeItems
        .filter((e) => e.paymentStatus === 'pending')
        .reduce((s, e) => s + (e.amount || 0), 0),
    );
    const pendingOther = Math.round(
      otherItems
        .filter((e) => e.paymentStatus === 'pending')
        .reduce((s, e) => s + (e.amount || 0), 0),
    );
    const pendingVat = Math.round(
      vatPaymentItems
        .filter((v) => v.paymentStatus === 'pending')
        .reduce((s, v) => s + (v.amount || 0), 0),
    );

    const totalOperatingIncome = traComp.grossTaxableRevenue;
    const totalOutflows =
      payrollTotalCost + officeExpensesTotal + vatPaymentsTotal + otherExpensesTotal;
    const netProfit = totalOperatingIncome - totalOutflows;
    const pendingTotal = pendingPayroll + pendingOffice + pendingOther + pendingVat;

    return {
      periodLabel: period.label,
      start: period.start,
      end: period.end,
      interestEarned: traComp.interestEarned,
      penaltyEarned: traComp.penaltyEarned,
      taxableFeeIncome: traComp.taxableFeeIncome,
      totalOperatingIncome,
      principalRecovered: traComp.principalRecovered,
      payrollGross: payrollGrossWithAllowances,
      payrollPaye: traComp.payeTotal,
      payrollSdl: traComp.sdlTotal,
      payrollTotalCost,
      payrollPaidOut,
      officeExpensesTotal,
      otherExpensesTotal,
      vatPaymentsTotal,
      totalOutflows,
      netProfit,
      pendingTotal,
      payrollItems: traComp.filteredPayroll,
      officeItems,
      otherItems,
      vatPaymentItems,
      sdlApplicable: store.profile.sdlApplicable,
    };
  }, [traComp, store.vatPayments, store.profile.sdlApplicable, period]);

  const chartData = useMemo(
    () => [
      { name: 'Mapato', amount: summary.totalOperatingIncome, fill: '#047857' },
      { name: 'Mishahara', amount: summary.payrollTotalCost, fill: '#1e40af' },
      { name: 'Ofisi', amount: summary.officeExpensesTotal, fill: '#d97706' },
      { name: 'VAT', amount: summary.vatPaymentsTotal, fill: '#7c3aed' },
      { name: 'Mengine', amount: summary.otherExpensesTotal, fill: '#475569' },
    ],
    [summary],
  );

  const handleQuickFillStaff = (staffId: string) => {
    const found = staffAccounts.find((s) => s.id === staffId);
    if (!found) return;
    setPayName(found.fullName);
    setPayRole(found.roleTitle || '');
  };

  const handleAddPayroll = (e: React.FormEvent) => {
    e.preventDefault();
    const grossSalary = Math.round(Number(payGross) || 0);
    if (!payName.trim() || grossSalary <= 0) {
      setErrorMsg('Weka jina la mfanyakazi na mshahara ghafi unaozidi sifuri.');
      return;
    }
    setErrorMsg('');
    const allowances = Math.max(0, Math.round(Number(payAllowances) || 0));
    const otherDeductions = Math.max(0, Math.round(Number(payOtherDed) || 0));
    setStore((prev) => ({
      ...prev,
      payroll: [
        {
          id: makeLocalId('pay'),
          periodMonth: payMonth || currentMonth,
          employeeName: payName.trim(),
          roleTitle: payRole.trim(),
          tinOrId: payTin.trim(),
          grossSalary,
          allowances,
          otherDeductions,
          secondaryEmployment: paySecondary,
          paymentStatus: payStatus,
          paymentMethod: payMethod,
          paymentRef: payRef.trim(),
          paidDate: payStatus === 'paid' ? today : '',
        },
        ...prev.payroll,
      ],
    }));
    setPayName('');
    setPayRole('');
    setPayTin('');
    setPayGross('');
    setPayAllowances('');
    setPayOtherDed('');
    setPayRef('');
    setPaySecondary(false);
    setNotice('Mshahara wa mfanyakazi umehifadhiwa na kusasisha Mapato & Matumizi.');
  };

  const handleTogglePayrollPaid = (id: string) => {
    setStore((prev) => ({
      ...prev,
      payroll: prev.payroll.map((p) => {
        if (p.id !== id) return p;
        const nextStatus: TraPaymentStatus = p.paymentStatus === 'paid' ? 'pending' : 'paid';
        return {
          ...p,
          paymentStatus: nextStatus,
          paidDate: nextStatus === 'paid' ? today : '',
        };
      }),
    }));
  };

  const handleDeletePayroll = (id: string) => {
    setStore((prev) => ({ ...prev, payroll: prev.payroll.filter((p) => p.id !== id) }));
  };

  const handleAddExpense = (group: TraExpenseGroup) => (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Math.round(Number(expAmount) || 0);
    if (amount <= 0) {
      setErrorMsg('Weka kiasi sahihi cha matumizi kinachozidi sifuri.');
      return;
    }
    setErrorMsg('');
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
          group,
          paymentStatus: expStatus,
          paymentMethod: expMethod,
          paidDate: expStatus === 'paid' ? expDate || today : '',
        },
        ...prev.expenses,
      ],
    }));
    setExpDescription('');
    setExpReceiptRef('');
    setExpAmount('');
    setNotice(
      group === 'office'
        ? `Matumizi ya ofisi (${formatTZS(amount)}) yamehifadhiwa.`
        : `Matumizi mengine (${formatTZS(amount)}) yamehifadhiwa.`,
    );
  };

  const handleToggleExpensePaid = (id: string) => {
    setStore((prev) => ({
      ...prev,
      expenses: prev.expenses.map((e) => {
        if (e.id !== id) return e;
        const nextStatus: TraPaymentStatus = e.paymentStatus === 'pending' ? 'paid' : 'pending';
        return { ...e, paymentStatus: nextStatus, paidDate: nextStatus === 'paid' ? today : '' };
      }),
    }));
  };

  const handleDeleteExpense = (id: string) => {
    setStore((prev) => ({ ...prev, expenses: prev.expenses.filter((e) => e.id !== id) }));
  };

  const handleAddVatPayment = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Math.round(Number(vatAmount) || 0);
    if (amount <= 0) {
      setErrorMsg('Weka kiasi cha malipo ya VAT kinachozidi sifuri.');
      return;
    }
    setErrorMsg('');
    setStore((prev) => ({
      ...prev,
      vatPayments: [
        {
          id: makeLocalId('vatp'),
          periodMonth: vatMonth || currentMonth,
          date: vatDate || today,
          description: vatDesc.trim() || `Malipo ya VAT (${vatMonth || currentMonth})`,
          amount,
          controlNumber: vatControlNo.trim(),
          paymentMethod: vatMethod,
          paymentStatus: vatStatus,
          notes: vatNotes.trim(),
        },
        ...(prev.vatPayments || []),
      ],
    }));
    setVatDesc('');
    setVatAmount('');
    setVatControlNo('');
    setVatNotes('');
    setNotice(`Malipo ya VAT (${formatTZS(amount)}) yamehifadhiwa.`);
  };

  const handleToggleVatPaid = (id: string) => {
    setStore((prev) => ({
      ...prev,
      vatPayments: (prev.vatPayments || []).map((v) =>
        v.id === id
          ? { ...v, paymentStatus: v.paymentStatus === 'pending' ? 'paid' : 'pending' }
          : v,
      ),
    }));
  };

  const handleDeleteVatPayment = (id: string) => {
    setStore((prev) => ({
      ...prev,
      vatPayments: (prev.vatPayments || []).filter((v) => v.id !== id),
    }));
  };

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true);
    setErrorMsg('');
    try {
      await downloadExpensesPnlPdf(company, summary);
      setNotice('Ripoti ya PDF ya Mapato & Matumizi imepakuliwa.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Imeshindwa kupakua PDF.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadCsv = () => {
    try {
      downloadExpensesPnlCsv(company, summary);
      setNotice('Faili la Excel/CSV la Mapato & Matumizi limepakuliwa.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Imeshindwa kupakua CSV.');
    }
  };

  const yearOptions = useMemo(() => {
    const out: number[] = [];
    for (let y = currentYear + 1; y >= currentYear - 5; y--) out.push(y);
    return out;
  }, [currentYear]);

  const subTabs: { id: ExpensesSubTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'pnl', label: 'Mapato vs Matumizi', icon: Scale },
    { id: 'payroll', label: `Mishahara (${summary.payrollItems.length})`, icon: Users },
    { id: 'office', label: `Matumizi ya Ofisi (${summary.officeItems.length})`, icon: Building2 },
    { id: 'vat', label: `VAT (${summary.vatPaymentItems.length})`, icon: Landmark },
    { id: 'other', label: `Matumizi Mengine (${summary.otherItems.length})`, icon: Receipt },
  ];

  const renderExpenseSection = (group: TraExpenseGroup) => {
    const items = group === 'office' ? summary.officeItems : summary.otherItems;
    const total = group === 'office' ? summary.officeExpensesTotal : summary.otherExpensesTotal;
    const categories = group === 'office' ? OFFICE_EXPENSE_CATEGORIES : OTHER_EXPENSE_CATEGORIES;
    const title =
      group === 'office'
        ? 'Rekodi & Lipa Matumizi ya Ofisi'
        : 'Rekodi & Lipa Matumizi Mengine ya Biashara';

    return (
      <div className="space-y-4">
        <form
          onSubmit={handleAddExpense(group)}
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3"
        >
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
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
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Aina ya Matumizi</label>
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {categories.map((c) => (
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
                placeholder="mf. 120000"
                className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                required
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Njia ya Malipo</label>
              <select
                value={expMethod}
                onChange={(e) => setExpMethod(e.target.value as TraPaymentMethod)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {PAYMENT_METHOD_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Hali</label>
              <select
                value={expStatus}
                onChange={(e) => setExpStatus(e.target.value as TraPaymentStatus)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="paid">Imelipwa</option>
                <option value="pending">Inasubiri (Haijalipwa)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={expDescription}
              onChange={(e) => setExpDescription(e.target.value)}
              placeholder="Maelezo (mf. Bili ya umeme LUKU / Kodi ya mwezi)"
              className="sm:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={expReceiptRef}
              onChange={(e) => setExpReceiptRef(e.target.value)}
              placeholder="Risiti / EFD No (hiari)"
              className="px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={expAllowable}
                onChange={(e) => setExpAllowable(e.target.checked)}
                className="rounded border-slate-300 text-emerald-700"
              />
              <span>Inakubalika kupunguza kodi kwenye ripoti ya TRA</span>
            </label>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Hifadhi Matumizi</span>
            </button>
          </div>
        </form>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
            <span className="font-bold text-slate-900">
              {group === 'office' ? 'Orodha ya Matumizi ya Ofisi' : 'Orodha ya Matumizi Mengine'}
            </span>
            <span className="font-mono-num font-bold text-slate-900">
              Jumla: {formatTZS(total)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5">Tarehe</th>
                  <th className="text-left px-4 py-2.5">Aina & Maelezo</th>
                  <th className="text-left px-4 py-2.5">Njia / Risiti</th>
                  <th className="text-left px-4 py-2.5">Hali</th>
                  <th className="text-right px-4 py-2.5">Kiasi (TZS)</th>
                  <th className="text-right px-4 py-2.5">Hatua</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Hakuna rekodi za matumizi kwa kipindi hiki bado.
                    </td>
                  </tr>
                ) : (
                  items.map((item) => {
                    const isPaid = item.paymentStatus !== 'pending';
                    return (
                      <tr key={item.id}>
                        <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">{item.date}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{item.category}</div>
                          {item.description && (
                            <div className="text-[11px] text-slate-500">{item.description}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          <div>{item.paymentMethod ? getPaymentMethodLabel(item.paymentMethod) : '-'}</div>
                          {item.receiptRef && (
                            <div className="text-[11px] font-mono-num text-slate-500">
                              Risiti: {item.receiptRef}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => handleToggleExpensePaid(item.id)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold border whitespace-nowrap ${
                              isPaid
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                            }`}
                          >
                            {isPaid ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <Clock className="w-3 h-3" />
                            )}
                            <span>{isPaid ? 'Imelipwa' : 'Lipa Sasa'}</span>
                          </button>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                          {formatTZS(item.amount)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteExpense(item.id)}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                            aria-label="Futa matumizi"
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
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Wallet className="w-5 h-5 text-emerald-700" />
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Mishahara, Matumizi ya Ofisi & VAT
              </h2>
            </div>
            <p className="text-xs text-slate-600">
              Simamia malipo ya wafanyakazi, kodi/bili za ofisi, VAT na matumizi mengine — yanaunganishwa moja kwa moja na <strong>Mapato ya Riba/Adhabu</strong> na <strong>Ripoti ya TRA</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenTraReturns}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
            >
              <Landmark className="w-3.5 h-3.5" />
              <span>Fungua TRA</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={isExportingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{isExportingPdf ? 'Inatengeneza...' : 'Pakua PDF'}</span>
            </button>
          </div>
        </div>

        {/* Period controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-100">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kipindi</label>
            <select
              value={periodMode}
              onChange={(e) => setPeriodMode(e.target.value as TraPeriodMode)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="month">Kila Mwezi</option>
              <option value="quarter">Robo Mwaka</option>
              <option value="year">Mwaka Mzima</option>
              <option value="custom">Tarehe Maalum</option>
            </select>
          </div>

          {periodMode === 'month' && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mwezi</label>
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
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mwaka</label>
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
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Robo</label>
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
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kuanzia</label>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Hadi</label>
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
                Kipindi: <strong className="text-slate-900">{period.label}</strong>
              </span>
              <span className="text-[11px] text-emerald-700 font-semibold">
                Imeunganishwa na TRA ✓
              </span>
            </div>
          </div>
        </div>

        {(notice || errorMsg) && (
          <div
            className={`px-3.5 py-2.5 rounded-lg text-xs border ${
              errorMsg
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {errorMsg || notice}
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Mapato ya Ofisi (Riba + Adhabu + Ada)
          </div>
          <div className="text-xl font-bold font-mono-num text-emerald-800 mt-1">
            {formatTZS(summary.totalOperatingIncome)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Mtaji uliokusanywa: {formatTZS(summary.principalRecovered)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Jumla ya Matumizi (Mishahara + Ofisi + VAT + Mengine)
          </div>
          <div className="text-xl font-bold font-mono-num text-red-700 mt-1">
            {formatTZS(summary.totalOutflows)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Mishahara: {formatTZS(summary.payrollTotalCost)} · Ofisi: {formatTZS(summary.officeExpensesTotal)}
          </div>
        </div>

        <div
          className={`border rounded-xl p-4 ${
            summary.netProfit >= 0
              ? 'bg-emerald-50/50 border-emerald-200'
              : 'bg-red-50/50 border-red-200'
          }`}
        >
          <div
            className={`text-xs font-medium ${
              summary.netProfit >= 0 ? 'text-emerald-900' : 'text-red-900'
            }`}
          >
            {summary.netProfit >= 0 ? 'Faida / Salio Halisi la Ofisi' : 'Nakisi / Hasara ya Kipindi'}
          </div>
          <div
            className={`text-xl font-bold font-mono-num mt-1 ${
              summary.netProfit >= 0 ? 'text-emerald-900' : 'text-red-900'
            }`}
          >
            {formatTZS(summary.netProfit)}
          </div>
          <div className="text-[11px] text-slate-600 mt-1">
            VAT: {formatTZS(summary.vatPaymentsTotal)} · Mengine: {formatTZS(summary.otherExpensesTotal)}
          </div>
        </div>

        <div className="bg-amber-50/50 border border-amber-200 rounded-xl p-4">
          <div className="text-xs font-medium text-amber-900">
            Malipo Yanayosubiri (Pending)
          </div>
          <div className="text-xl font-bold font-mono-num text-amber-900 mt-1">
            {formatTZS(summary.pendingTotal)}
          </div>
          <div className="text-[11px] text-amber-800 mt-1">
            Mishahara, bili au VAT ambazo hazijalipwa bado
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

      {/* SUBTAB 1: P&L RECONCILIATION */}
      {subTab === 'pnl' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">
                Ulinganifu wa Mapato na Matumizi ya Ofisi ({period.label})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5">Kipengele</th>
                    <th className="text-right px-4 py-2.5">Kiasi (TZS)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">Mapato ya Riba ya Mikopo</td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-emerald-800">
                      {formatTZS(summary.interestEarned)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">Mapato ya Adhabu za Kuchelewa</td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-emerald-800">
                      {formatTZS(summary.penaltyEarned)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">Ada Zingine za Huduma</td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-emerald-800">
                      {formatTZS(summary.taxableFeeIncome)}
                    </td>
                  </tr>
                  <tr className="bg-emerald-50/70">
                    <td className="px-4 py-2.5 font-bold text-emerald-950">
                      Jumla ya Mapato ya Uendeshaji
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-bold text-emerald-950">
                      {formatTZS(summary.totalOperatingIncome)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">
                      (-) Mishahara ya Wafanyakazi & SDL 3.5%
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-red-700">
                      -{formatTZS(summary.payrollTotalCost)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">(-) Matumizi ya Ofisi</td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-red-700">
                      -{formatTZS(summary.officeExpensesTotal)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">(-) Malipo ya VAT (TRA)</td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-red-700">
                      -{formatTZS(summary.vatPaymentsTotal)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-700">(-) Matumizi Mengine</td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-red-700">
                      -{formatTZS(summary.otherExpensesTotal)}
                    </td>
                  </tr>
                  <tr className="bg-red-50/60">
                    <td className="px-4 py-2.5 font-bold text-red-950">Jumla ya Matumizi Yote</td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-bold text-red-950">
                      -{formatTZS(summary.totalOutflows)}
                    </td>
                  </tr>
                  <tr className={summary.netProfit >= 0 ? 'bg-emerald-100/70' : 'bg-red-100/70'}>
                    <td className="px-4 py-3 font-bold text-slate-950">
                      {summary.netProfit >= 0 ? 'FAIDA / SALIO HALISI' : 'HASARA / NAKISI'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num font-bold text-base text-slate-950">
                      {formatTZS(summary.netProfit)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col">
            <h3 className="text-sm font-bold text-slate-900 mb-3">
              Grafu: Mapato vs Matumizi
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis
                    tick={{ fontSize: 10, fill: '#64748b' }}
                    tickFormatter={(v) =>
                      v >= 1_000_000
                        ? `${(v / 1_000_000).toFixed(1)}M`
                        : v >= 1_000
                          ? `${Math.round(v / 1_000)}K`
                          : String(v)
                    }
                  />
                  <Tooltip
                    formatter={(value: unknown) => [formatTZS(Number(value) || 0), 'Kiasi']}
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '8px',
                      borderColor: '#cbd5e1',
                    }}
                  />
                  <Bar dataKey="amount" radius={[6, 6, 0, 0]}>
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
              Rejesho la mtaji ({formatTZS(summary.principalRecovered)}) halijumuishwi kama faida ya uendeshaji ili kuweka ulinganifu sahihi wa mahesabu ya ofisi na TRA.
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: STAFF PAYROLL */}
      {subTab === 'payroll' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddPayroll}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Lipa Mshahara wa Mfanyakazi (PAYE & SDL Zinakokotolewa Kiotomatiki)
              </h3>
              {staffAccounts.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) handleQuickFillStaff(e.target.value);
                  }}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-slate-50"
                >
                  <option value="">Chagua mfanyakazi kutoka mfumo...</option>
                  {staffAccounts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.roleTitle})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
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
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Jina la Mfanyakazi
                </label>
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
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Cheo / Nafasi
                </label>
                <input
                  type="text"
                  value={payRole}
                  onChange={(e) => setPayRole(e.target.value)}
                  placeholder="mf. Afisa Mikopo"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Mshahara Ghafi (TZS)
                </label>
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
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Posho (Hiari)
                </label>
                <input
                  type="number"
                  min={0}
                  value={payAllowances}
                  onChange={(e) => setPayAllowances(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Makato Mengine (NSSF n.k)
                </label>
                <input
                  type="number"
                  min={0}
                  value={payOtherDed}
                  onChange={(e) => setPayOtherDed(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  TIN / NIDA (Hiari)
                </label>
                <input
                  type="text"
                  value={payTin}
                  onChange={(e) => setPayTin(e.target.value)}
                  placeholder="123-456-789"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Njia ya Malipo
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as TraPaymentMethod)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {PAYMENT_METHOD_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Hali ya Malipo
                </label>
                <select
                  value={payStatus}
                  onChange={(e) => setPayStatus(e.target.value as TraPaymentStatus)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="paid">Imelipwa</option>
                  <option value="pending">Inasubiri (Haijalipwa)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Rejea ya Malipo
                </label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="mf. TXN-12345"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Rekodi Mshahara</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={paySecondary}
                  onChange={(e) => setPaySecondary(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700"
                />
                <span>Ajira ya Pili (30% PAYE flat)</span>
              </label>
              {Number(payGross) > 0 && (
                <div className="font-mono-num text-[11px]">
                  PAYE:{' '}
                  <strong className="text-amber-800">
                    {formatTZS(calculateMonthlyPaye(Number(payGross), paySecondary))}
                  </strong>{' '}
                  · Halisi (Net):{' '}
                  <strong className="text-emerald-800">
                    {formatTZS(
                      Math.max(
                        0,
                        Number(payGross) +
                          (Number(payAllowances) || 0) -
                          calculateMonthlyPaye(Number(payGross), paySecondary) -
                          (Number(payOtherDed) || 0),
                      ),
                    )}
                  </strong>
                </div>
              )}
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-900">
                Orodha ya Mishahara ({period.label})
              </span>
              <span className="font-mono-num font-bold text-slate-900">
                Jumla: {formatTZS(summary.payrollTotalCost)} (PAYE: {formatTZS(summary.payrollPaye)})
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5">Mwezi</th>
                    <th className="text-left px-4 py-2.5">Mfanyakazi</th>
                    <th className="text-right px-4 py-2.5">Ghafi + Posho</th>
                    <th className="text-right px-4 py-2.5">PAYE / Makato</th>
                    <th className="text-right px-4 py-2.5">Mshahara Halisi</th>
                    <th className="text-left px-4 py-2.5">Hali</th>
                    <th className="text-right px-4 py-2.5">Hatua</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.payrollItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        Hakuna mishahara iliyorekodiwa kwa kipindi hiki bado.
                      </td>
                    </tr>
                  ) : (
                    summary.payrollItems.map((p) => {
                      const paye = calculateMonthlyPaye(p.grossSalary, p.secondaryEmployment);
                      const grossTotal = (p.grossSalary || 0) + (p.allowances || 0);
                      const totalDed = paye + (p.otherDeductions || 0);
                      const netPay = Math.max(0, grossTotal - totalDed);
                      const isPaid = p.paymentStatus === 'paid';
                      return (
                        <tr key={p.id}>
                          <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">
                            {p.periodMonth}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-900">{p.employeeName}</div>
                            <div className="text-[11px] text-slate-500">
                              {p.roleTitle || 'Mfanyakazi'}
                              {p.paymentMethod ? ` · ${getPaymentMethodLabel(p.paymentMethod)}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-num whitespace-nowrap">
                            {formatTZS(grossTotal)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-num text-amber-800 whitespace-nowrap">
                            -{formatTZS(totalDed)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-num font-bold text-emerald-800 whitespace-nowrap">
                            {formatTZS(netPay)}
                          </td>
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() => handleTogglePayrollPaid(p.id)}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold border whitespace-nowrap ${
                                isPaid
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                              }`}
                            >
                              {isPaid ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <Clock className="w-3 h-3" />
                              )}
                              <span>{isPaid ? 'Imelipwa' : 'Lipa Mshahara'}</span>
                            </button>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeletePayroll(p.id)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                              aria-label="Futa mshahara"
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
          </div>
        </div>
      )}

      {/* SUBTAB 3: OFFICE EXPENSES */}
      {subTab === 'office' && renderExpenseSection('office')}

      {/* SUBTAB 4: VAT PAYMENTS */}
      {subTab === 'vat' && (
        <div className="space-y-4">
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-3">
            <div>
              <strong>Hali ya VAT kutoka Moduli ya TRA:</strong> Output VAT{' '}
              <span className="font-mono-num font-semibold">{formatTZS(traComp.outputVat)}</span> ·
              Input VAT{' '}
              <span className="font-mono-num font-semibold">{formatTZS(traComp.inputVatClaimable)}</span> ·
              VAT Halisi Inayodaiwa:{' '}
              <span className="font-mono-num font-bold">{formatTZS(traComp.netVatPayable)}</span>
            </div>
            <button
              type="button"
              onClick={onOpenTraReturns}
              className="px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 font-semibold hover:bg-emerald-100 whitespace-nowrap"
            >
              Hariri Hesabu ya VAT
            </button>
          </div>

          <form
            onSubmit={handleAddVatPayment}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Rekodi Malipo ya VAT (TRA)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mwezi</label>
                <input
                  type="month"
                  value={vatMonth}
                  onChange={(e) => setVatMonth(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tarehe</label>
                <input
                  type="date"
                  value={vatDate}
                  onChange={(e) => setVatDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kiasi (TZS)</label>
                <input
                  type="number"
                  min={1}
                  value={vatAmount}
                  onChange={(e) => setVatAmount(e.target.value)}
                  placeholder="mf. 180000"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Control / PRN No
                </label>
                <input
                  type="text"
                  value={vatControlNo}
                  onChange={(e) => setVatControlNo(e.target.value)}
                  placeholder="991234567890"
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Njia</label>
                <select
                  value={vatMethod}
                  onChange={(e) => setVatMethod(e.target.value as TraPaymentMethod)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {PAYMENT_METHOD_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Hali</label>
                <select
                  value={vatStatus}
                  onChange={(e) => setVatStatus(e.target.value as TraPaymentStatus)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="paid">Imelipwa</option>
                  <option value="pending">Inasubiri</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={vatDesc}
                onChange={(e) => setVatDesc(e.target.value)}
                placeholder="Maelezo (mf. Malipo ya VAT mwezi husika)"
                className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                value={vatNotes}
                onChange={(e) => setVatNotes(e.target.value)}
                placeholder="Kumbukumbu ya ziada (hiari)"
                className="flex-1 min-w-[160px] px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Hifadhi VAT</span>
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900">Orodha ya Malipo ya VAT</span>
              <span className="font-mono-num font-bold text-slate-900">
                Jumla: {formatTZS(summary.vatPaymentsTotal)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5">Tarehe / Mwezi</th>
                    <th className="text-left px-4 py-2.5">Maelezo & PRN</th>
                    <th className="text-left px-4 py-2.5">Njia</th>
                    <th className="text-left px-4 py-2.5">Hali</th>
                    <th className="text-right px-4 py-2.5">Kiasi (TZS)</th>
                    <th className="text-right px-4 py-2.5">Hatua</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.vatPaymentItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Hakuna malipo ya VAT yaliyorekodiwa kwa kipindi hiki bado.
                      </td>
                    </tr>
                  ) : (
                    summary.vatPaymentItems.map((v) => {
                      const isPaid = v.paymentStatus !== 'pending';
                      return (
                        <tr key={v.id}>
                          <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">
                            <div>{v.date}</div>
                            <div className="text-[11px] text-slate-500">{v.periodMonth}</div>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-900">{v.description}</div>
                            <div className="text-[11px] font-mono-num text-slate-500">
                              PRN: {v.controlNumber || '-'}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {getPaymentMethodLabel(v.paymentMethod)}
                          </td>
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() => handleToggleVatPaid(v.id)}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold border whitespace-nowrap ${
                                isPaid
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                              }`}
                            >
                              {isPaid ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <Clock className="w-3 h-3" />
                              )}
                              <span>{isPaid ? 'Imelipwa' : 'Lipa VAT'}</span>
                            </button>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-num font-bold text-slate-900">
                            {formatTZS(v.amount)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteVatPayment(v.id)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                              aria-label="Futa malipo ya VAT"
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
          </div>
        </div>
      )}

      {/* SUBTAB 5: OTHER EXPENSES */}
      {subTab === 'other' && renderExpenseSection('other')}
    </div>
  );
};
