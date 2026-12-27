import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Plus,
  Printer,
  Receipt as ReceiptIcon,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Customer, Loan, PaymentMethod, Repayment } from '../types';
import {
  formatDateSW,
  formatTZS,
  getLoanRemainingBalance,
  getPaymentMethodLabel,
  getPeriodBounds,
  isDateInRange,
  todayISO,
} from '../utils/finance';
import { AdminPasswordConfirmField } from './AdminPasswordConfirmField';

interface CollectionsReceiptsViewProps {
  customers: Customer[];
  loans: Loan[];
  repayments: Repayment[];
  onOpenRepay: (loan: Loan) => void;
  onViewReceipt: (repayment: Repayment) => void;
  onDeleteRepayment: (repayment: Repayment, adminPassword: string) => Promise<void>;
  canManageRepayments?: boolean;
}

export const CollectionsReceiptsView: React.FC<CollectionsReceiptsViewProps> = ({
  customers,
  loans,
  repayments,
  onOpenRepay,
  onViewReceipt,
  onDeleteRepayment,
  canManageRepayments = true,
}) => {
  const [periodTab, setPeriodTab] = useState<'all' | 'day' | 'week' | 'month' | 'year'>('all');
  const [breakdownMode, setBreakdownMode] = useState<'weekly' | 'monthly'>('weekly');
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string | null>(null);
  const [selectedLoanId, setSelectedLoanId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [customerFilter, setCustomerFilter] = useState<string>('all');

  const [deleteTarget, setDeleteTarget] = useState<Repayment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteAdminPassword, setDeleteAdminPassword] = useState('');

  const today = todayISO();
  const yesterday = useMemo(() => {
    const [y, m, d] = today.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    dt.setDate(dt.getDate() - 1);
    const yy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }, [today]);
  const bounds = useMemo(() => getPeriodBounds(today), [today]);

  const customerMap = useMemo(() => {
    const map = new Map<string, Customer>();
    for (const c of customers) map.set(c.id, c);
    return map;
  }, [customers]);

  const loanMap = useMemo(() => {
    const map = new Map<string, Loan>();
    for (const l of loans) map.set(l.id, l);
    return map;
  }, [loans]);

  const activeLoans = useMemo(() => {
    return loans
      .filter((l) => l.status !== 'completed' && getLoanRemainingBalance(l) > 0)
      .sort((a, b) => {
        const nameA = customerMap.get(a.customerId)?.fullName || '';
        const nameB = customerMap.get(b.customerId)?.fullName || '';
        return nameA.localeCompare(nameB);
      });
  }, [loans, customerMap]);

  const sortedCustomersWithRepayments = useMemo(() => {
    const ids = new Set(repayments.map((r) => r.customerId));
    return customers
      .filter((c) => ids.has(c.id))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [customers, repayments]);

  const periodStats = useMemo(() => {
    const calcRange = (start: string, end: string) => {
      const items = repayments.filter((r) => isDateInRange(r.paymentDate, start, end));
      const interest = items.reduce((s, r) => s + r.interestPortion, 0);
      const penalty = items.reduce((s, r) => s + r.penaltyPortion, 0);
      return {
        items,
        principal: items.reduce((s, r) => s + r.principalPortion, 0),
        interest,
        penalty,
        profit: interest + penalty,
        total: items.reduce((s, r) => s + r.amount, 0),
      };
    };

    const allInterest = repayments.reduce((s, r) => s + r.interestPortion, 0);
    const allPenalty = repayments.reduce((s, r) => s + r.penaltyPortion, 0);

    return {
      day: calcRange(bounds.dayStart, bounds.dayEnd),
      week: calcRange(bounds.weekStart, bounds.weekEnd),
      month: calcRange(bounds.monthStart, bounds.monthEnd),
      year: calcRange(bounds.yearStart, bounds.yearEnd),
      all: {
        items: repayments,
        principal: repayments.reduce((s, r) => s + r.principalPortion, 0),
        interest: allInterest,
        penalty: allPenalty,
        profit: allInterest + allPenalty,
        total: repayments.reduce((s, r) => s + r.amount, 0),
      },
    };
  }, [repayments, bounds]);

  // Aggregate all historical collections by Week or by Month to show Mtaji & Faida across every period
  const groupedPeriods = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        count: number;
        principal: number;
        interest: number;
        penalty: number;
        profit: number;
        total: number;
      }
    >();

    for (const r of repayments) {
      let key = '';
      let label = '';
      const dateStr = r.paymentDate || today;
      if (breakdownMode === 'weekly') {
        const b = getPeriodBounds(dateStr);
        key = b.weekStart;
        label = `Wiki: ${formatDateSW(b.weekStart)} – ${formatDateSW(b.weekEnd)}`;
      } else {
        key = dateStr.slice(0, 7); // YYYY-MM
        const [yr, mo] = key.split('-').map(Number);
        const monthNames = [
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
        label = `${monthNames[(mo || 1) - 1]} ${yr}`;
      }

      const existing = map.get(key) || {
        key,
        label,
        count: 0,
        principal: 0,
        interest: 0,
        penalty: 0,
        profit: 0,
        total: 0,
      };
      existing.count += 1;
      existing.principal += r.principalPortion;
      existing.interest += r.interestPortion;
      existing.penalty += r.penaltyPortion;
      existing.profit += r.interestPortion + r.penaltyPortion;
      existing.total += r.amount;
      map.set(key, existing);
    }

    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [repayments, breakdownMode, today]);

  const availableReceiptDates = useMemo(() => {
    const map = new Map<string, { date: string; count: number; total: number }>();
    for (const r of repayments) {
      if (!r.paymentDate) continue;
      const prev = map.get(r.paymentDate) || { date: r.paymentDate, count: 0, total: 0 };
      prev.count += 1;
      prev.total += r.amount;
      map.set(r.paymentDate, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [repayments]);

  const selectedDateSummary = useMemo(() => {
    if (!selectedDate) return null;
    const items = repayments.filter((r) => r.paymentDate === selectedDate);
    return {
      date: selectedDate,
      items: items.sort((a, b) => {
        const numA = Number((a.receiptNumber || '').replace(/[^\d]/g, '')) || 0;
        const numB = Number((b.receiptNumber || '').replace(/[^\d]/g, '')) || 0;
        return numB - numA;
      }),
      total: items.reduce((s, r) => s + r.amount, 0),
    };
  }, [repayments, selectedDate]);

  const visibleRepayments = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const baseItems = selectedDate
      ? repayments.filter((r) => r.paymentDate === selectedDate)
      : selectedPeriodKey
        ? repayments.filter((r) => {
            const dateStr = r.paymentDate || today;
            if (breakdownMode === 'weekly') {
              return getPeriodBounds(dateStr).weekStart === selectedPeriodKey;
            }
            return dateStr.slice(0, 7) === selectedPeriodKey;
          })
        : periodStats[periodTab].items;

    return baseItems
      .filter((rep) => {
        if (methodFilter !== 'all' && rep.paymentMethod !== methodFilter) {
          return false;
        }
        if (customerFilter !== 'all' && rep.customerId !== customerFilter) {
          return false;
        }
        if (!q) return true;
        const cust = customerMap.get(rep.customerId);
        const loan = loanMap.get(rep.loanId);
        const haystack = [
          rep.receiptNumber,
          rep.paymentDate,
          cust?.fullName || '',
          cust?.phone || '',
          loan?.loanTypeName || '',
          getPaymentMethodLabel(rep.paymentMethod),
          rep.channelDetail || '',
          rep.notes || '',
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => {
        const dateCmp = (b.paymentDate || '').localeCompare(a.paymentDate || '');
        if (dateCmp !== 0) return dateCmp;
        const numA = Number((a.receiptNumber || '').replace(/[^\d]/g, '')) || 0;
        const numB = Number((b.receiptNumber || '').replace(/[^\d]/g, '')) || 0;
        return numB - numA;
      });
  }, [
    repayments,
    selectedDate,
    selectedPeriodKey,
    breakdownMode,
    periodStats,
    periodTab,
    methodFilter,
    customerFilter,
    searchTerm,
    customerMap,
    loanMap,
    today,
  ]);

  const filteredTotals = useMemo(() => {
    const principal = visibleRepayments.reduce((s, r) => s + r.principalPortion, 0);
    const interest = visibleRepayments.reduce((s, r) => s + r.interestPortion, 0);
    const penalty = visibleRepayments.reduce((s, r) => s + r.penaltyPortion, 0);
    return {
      principal,
      interest,
      penalty,
      profit: interest + penalty,
      total: visibleRepayments.reduce((s, r) => s + r.amount, 0),
    };
  }, [visibleRepayments]);

  const hasActiveFilters =
    periodTab !== 'all' ||
    Boolean(selectedDate) ||
    Boolean(selectedPeriodKey) ||
    methodFilter !== 'all' ||
    customerFilter !== 'all' ||
    searchTerm.trim().length > 0;

  const resetFilters = () => {
    setPeriodTab('all');
    setSelectedDate('');
    setSelectedPeriodKey(null);
    setMethodFilter('all');
    setCustomerFilter('all');
    setSearchTerm('');
  };

  const handleQuickPay = () => {
    const target = activeLoans.find((l) => l.id === selectedLoanId) || activeLoans[0];
    if (target) onOpenRepay(target);
  };

  const deletePreview = useMemo(() => {
    if (!deleteTarget) return null;
    const parentLoan = loanMap.get(deleteTarget.loanId) || null;
    const customer = customerMap.get(deleteTarget.customerId);
    if (!parentLoan) {
      return {
        customer,
        parentLoan: null,
        newBalance: null as number | null,
        willReopenLoan: false,
      };
    }
    const remainingForLoan = repayments.filter(
      (r) => r.id !== deleteTarget.id && r.loanId === parentLoan.id,
    );
    const sumPrincipal = Math.round(
      remainingForLoan.reduce((s, r) => s + (r.principalPortion || 0), 0),
    );
    const sumInterest = Math.round(
      remainingForLoan.reduce((s, r) => s + (r.interestPortion || 0), 0),
    );
    const sumPenalty = Math.round(
      remainingForLoan.reduce((s, r) => s + (r.penaltyPortion || 0), 0),
    );
    const nextPaid =
      Math.max(0, Math.min(parentLoan.totalPaidPrincipal || 0, sumPrincipal)) +
      Math.max(0, Math.min(parentLoan.totalPaidInterest || 0, sumInterest)) +
      Math.max(0, Math.min(parentLoan.totalPaidPenalty || 0, sumPenalty));
    const newBalance = Math.max(0, (parentLoan.totalDue || 0) - nextPaid);
    return {
      customer,
      parentLoan,
      newBalance,
      willReopenLoan: parentLoan.status === 'completed' && newBalance > 0,
    };
  }, [deleteTarget, loanMap, customerMap, repayments]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    if (!deleteAdminPassword.trim()) {
      setDeleteError('Tafadhali weka nenosiri (password) la Msimamizi Mkuu (Admin) ili kufuta risiti.');
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteRepayment(deleteTarget, deleteAdminPassword);
      setDeleteAdminPassword('');
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Imeshindikana kufuta rejesho. Jaribu tena.',
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Marejesho Yote, Mtaji, Faida &amp; Risiti za Malipo
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Pitia marejesho yote ya wateja, ongeza rejesho jipya, toa risiti au futa rejesho lililoingizwa kimakosa
          </p>
        </div>

        {canManageRepayments && (
          <div className="flex flex-wrap items-center gap-2">
            {activeLoans.length > 0 ? (
              <>
                <select
                  value={selectedLoanId || activeLoans[0]?.id || ''}
                  onChange={(e) => setSelectedLoanId(e.target.value)}
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg max-w-[260px]"
                  aria-label="Chagua mkopo wa kuongeza rejesho"
                >
                  {activeLoans.map((l) => {
                    const c = customerMap.get(l.customerId);
                    return (
                      <option key={l.id} value={l.id}>
                        {c?.fullName || 'Mteja'} ({l.loanTypeName}) — Salio {formatTZS(getLoanRemainingBalance(l))}
                      </option>
                    );
                  })}
                </select>
                <button
                  type="button"
                  onClick={handleQuickPay}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 whitespace-nowrap shadow-sm"
                >
                  <Plus className="w-4 h-4" />
                  <span>Ongeza Rejesho (Pokea &amp; Toa Risiti)</span>
                </button>
              </>
            ) : (
              <div className="px-3 py-2 text-xs text-slate-600 bg-slate-100 border border-slate-200 rounded-lg">
                Hakuna mkopo wenye salio la kudaiwa kwa sasa.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Past Receipt Date Lookup & Reprint Panel (Pinned at Top for Immediate Access) */}
      <section className="bg-white border border-emerald-200 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-center shrink-0">
              <CalendarDays className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Angalia &amp; Chapisha Tena Risiti za Tarehe Zilizopita
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Chagua au bonyeza tarehe husika ili kuona risiti zote zilizotolewa siku hiyo na kumchapishia tena mteja.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={selectedDate}
              max={today}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                setSelectedPeriodKey(null);
              }}
              aria-label="Chagua tarehe ya risiti zilizopita"
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-emerald-600"
            />
            <button
              type="button"
              onClick={() => {
                setSelectedDate(today);
                setSelectedPeriodKey(null);
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                selectedDate === today
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Leo
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedDate(yesterday);
                setSelectedPeriodKey(null);
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                selectedDate === yesterday
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Jana
            </button>
            {selectedDate && (
              <button
                type="button"
                onClick={() => setSelectedDate('')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg"
              >
                <X className="w-3.5 h-3.5" />
                <span>Ondoa Tarehe</span>
              </button>
            )}
          </div>
        </div>

        {availableReceiptDates.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
              Tarehe Zenye Risiti ({availableReceiptDates.length}) — Bonyeza Kufungua
            </div>
            <div className="flex flex-wrap items-center gap-1.5 max-h-28 overflow-y-auto pr-1">
              {availableReceiptDates.slice(0, 30).map((entry) => {
                const isSelected = selectedDate === entry.date;
                return (
                  <button
                    key={entry.date}
                    type="button"
                    onClick={() => {
                      setSelectedPeriodKey(null);
                      setSelectedDate((prev) => (prev === entry.date ? '' : entry.date));
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                    }`}
                  >
                    <span>{formatDateSW(entry.date)}</span>
                    <span
                      className={`font-mono-num text-[11px] px-1.5 py-0.5 rounded ${
                        isSelected ? 'bg-emerald-800 text-emerald-100' : 'bg-white text-slate-600'
                      }`}
                    >
                      {entry.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {selectedDateSummary && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-emerald-950">
                  Risiti za Tarehe {formatDateSW(selectedDateSummary.date)}
                  {selectedDateSummary.date < today ? ' (Tarehe Iliyopita)' : ''}
                </div>
                <div className="text-emerald-900">
                  Idadi:{' '}
                  <strong className="font-mono-num">{selectedDateSummary.items.length}</strong> · Jumla Iliyolipwa:{' '}
                  <strong className="font-mono-num">{formatTZS(selectedDateSummary.total)}</strong>
                </div>
              </div>
              {selectedDateSummary.items.length === 0 && (
                <span className="text-xs font-medium text-emerald-900">
                  Hakuna risiti iliyotolewa tarehe hii.
                </span>
              )}
            </div>

            {selectedDateSummary.items.length > 0 && (
              <div className="divide-y divide-emerald-200/80 bg-white rounded-lg border border-emerald-200/80 overflow-hidden">
                {selectedDateSummary.items.map((rep) => {
                  const cust = customerMap.get(rep.customerId);
                  return (
                    <div
                      key={rep.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs hover:bg-emerald-50/40"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 min-w-0">
                        <span className="font-mono-num font-bold text-slate-900">
                          {rep.receiptNumber}
                        </span>
                        <span className="font-semibold text-slate-800 truncate">
                          {cust?.fullName || 'Mteja'}
                        </span>
                        <span className="font-mono-num font-bold text-emerald-800">
                          {formatTZS(rep.amount)}
                        </span>
                        <span className="text-slate-500">
                          {getPaymentMethodLabel(rep.paymentMethod)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onViewReceipt(rep)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{rep.paymentDate < today ? 'Chapisha Tena Risiti' : 'Fungua Risiti'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Weekly, Monthly & Total Mtaji vs Faida Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Wiki Hii (Mtaji &amp; Faida)
            </h3>
            <span className="text-xs text-slate-600">
              {formatDateSW(bounds.weekStart)} – {formatDateSW(bounds.weekEnd)}
            </span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <div>
              <div className="text-xs font-medium text-slate-600">Mtaji</div>
              <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                {formatTZS(periodStats.week.principal)}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-600">Faida</div>
              <div className="font-mono-num font-bold text-emerald-800 mt-0.5">
                {formatTZS(periodStats.week.profit)}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-600">Jumla</div>
              <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                {formatTZS(periodStats.week.total)}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Mwezi Wote (Mtaji &amp; Faida)
            </h3>
            <span className="text-xs text-slate-600">
              {formatDateSW(bounds.monthStart)} – {formatDateSW(bounds.monthEnd)}
            </span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <div>
              <div className="text-xs font-medium text-slate-600">Mtaji</div>
              <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                {formatTZS(periodStats.month.principal)}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-600">Faida</div>
              <div className="font-mono-num font-bold text-emerald-800 mt-0.5">
                {formatTZS(periodStats.month.profit)}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-600">Jumla</div>
              <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                {formatTZS(periodStats.month.total)}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Makusanyo Yote (Muda Wote)
            </h3>
            <span className="text-xs text-slate-600">Risiti {repayments.length}</span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <div>
              <div className="text-xs font-medium text-slate-600">Mtaji</div>
              <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                {formatTZS(periodStats.all.principal)}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-600">Faida</div>
              <div className="font-mono-num font-bold text-emerald-800 mt-0.5">
                {formatTZS(periodStats.all.profit)}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-600">Jumla</div>
              <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                {formatTZS(periodStats.all.total)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Historical Breakdown by Every Week and Every Month */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Jedwali la Mtaji na Faida Iliyopatikana ({breakdownMode === 'weekly' ? 'Kila Wiki' : 'Kila Mwezi'})
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Orodha ya makusanyo yote kwa mgawanyo wa Mtaji, Riba, Adhabu, na Faida
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setBreakdownMode('weekly');
                setSelectedPeriodKey(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                breakdownMode === 'weekly'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Wiki Zote
            </button>
            <button
              type="button"
              onClick={() => {
                setBreakdownMode('monthly');
                setSelectedPeriodKey(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                breakdownMode === 'monthly'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Miezi Yote
            </button>
          </div>
        </div>

        {groupedPeriods.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Bado hakuna marejesho yaliyorekodiwa. Ukipokea marejesho, Mtaji na Faida kwa kila wiki na mwezi vitaonekana hapa.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-100 text-xs font-semibold text-slate-700 border-b border-slate-200">
                <tr>
                  <th className="text-left px-5 py-3">Kipindi</th>
                  <th className="text-right px-5 py-3">Risiti</th>
                  <th className="text-right px-5 py-3">Mtaji Uliokusanywa</th>
                  <th className="text-right px-5 py-3">Riba</th>
                  <th className="text-right px-5 py-3">Adhabu</th>
                  <th className="text-right px-5 py-3">Faida Iliyopatikana</th>
                  <th className="text-right px-5 py-3">Jumla Iliyokusanywa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {groupedPeriods.map((g) => {
                  const isActivePeriod = selectedPeriodKey === g.key && !selectedDate;
                  return (
                    <tr
                      key={g.key}
                      onClick={() => {
                        setSelectedDate('');
                        setSelectedPeriodKey((prev) => (prev === g.key ? null : g.key));
                      }}
                      title="Bonyeza kuona risiti za kipindi hiki"
                      className={`cursor-pointer transition-colors ${
                        isActivePeriod
                          ? 'bg-emerald-50 hover:bg-emerald-100/80'
                          : 'even:bg-slate-50/70 hover:bg-slate-100/70'
                      }`}
                    >
                      <td className="px-5 py-3 font-medium text-slate-900">
                        {g.label}
                        {isActivePeriod && (
                          <span className="ml-2 text-[10px] font-semibold text-emerald-800 uppercase">
                            (Imechaguliwa)
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right font-mono-num text-slate-700">{g.count}</td>
                      <td className="px-5 py-3 text-right font-mono-num text-slate-900">
                        {formatTZS(g.principal)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono-num text-slate-700">
                        {formatTZS(g.interest)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono-num text-amber-800">
                        {formatTZS(g.penalty)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono-num font-semibold text-emerald-800">
                        {formatTZS(g.profit)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono-num font-bold text-slate-900">
                        {formatTZS(g.total)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-100 border-t border-slate-200 text-xs font-bold text-slate-900">
                <tr>
                  <td className="px-5 py-3">JUMLA KUU</td>
                  <td className="px-5 py-3 text-right font-mono-num">{repayments.length}</td>
                  <td className="px-5 py-3 text-right font-mono-num">
                    {formatTZS(periodStats.all.principal)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono-num">
                    {formatTZS(periodStats.all.interest)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono-num text-amber-800">
                    {formatTZS(periodStats.all.penalty)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono-num text-emerald-800">
                    {formatTZS(periodStats.all.profit)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono-num">
                    {formatTZS(periodStats.all.total)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* Review All Repayments: Period Tabs + Search + Customer & Method Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'all' as const, label: `Marejesho Yote (${repayments.length})` },
              { id: 'day' as const, label: `Siku (${periodStats.day.items.length})` },
              { id: 'week' as const, label: `Wiki (${periodStats.week.items.length})` },
              { id: 'month' as const, label: `Mwezi (${periodStats.month.items.length})` },
              { id: 'year' as const, label: `Mwaka (${periodStats.year.items.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSelectedDate('');
                  setSelectedPeriodKey(null);
                  setPeriodTab(tab.id);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  !selectedDate && !selectedPeriodKey && periodTab === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-700 flex flex-wrap gap-3">
            <span>
              Risiti: <strong className="font-mono-num">{visibleRepayments.length}</strong>
            </span>
            <span>
              Mtaji: <strong className="font-mono-num">{formatTZS(filteredTotals.principal)}</strong>
            </span>
            <span>
              Faida: <strong className="font-mono-num text-emerald-800">{formatTZS(filteredTotals.profit)}</strong>
            </span>
            <span>
              Jumla: <strong className="font-mono-num">{formatTZS(filteredTotals.total)}</strong>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-5 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tafuta risiti #, mteja, simu, mkopo, njia au maelezo..."
              className="w-full pl-8 pr-8 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-slate-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="Futa utafutaji"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="md:col-span-4">
            <select
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white"
              aria-label="Chuja kwa mteja"
            >
              <option value="all">Wateja Wote ({sortedCustomersWithRepayments.length})</option>
              {sortedCustomersWithRepayments.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName} ({c.phone})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value as 'all' | PaymentMethod)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white"
              aria-label="Chuja kwa njia ya malipo"
            >
              <option value="all">Njia Zote</option>
              <option value="cash">Taslimu (Cash)</option>
              <option value="mobile_money">Simu (M-Pesa / Tigo)</option>
              <option value="bank">Benki</option>
            </select>
          </div>

          <div className="md:col-span-1 flex items-center justify-end">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                title="Safisha vichujio vyote"
                className="w-full md:w-auto inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="md:hidden">Safisha Vichujio</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Receipts Ledger */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {visibleRepayments.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <ReceiptIcon className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-700">
              {repayments.length === 0
                ? 'Bado hakuna marejesho yaliyorekodiwa.'
                : 'Hakuna marejesho yanayolingana na utafutaji au kichujio chako.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Onyesha Marejesho Yote</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-100 text-xs font-semibold text-slate-700 border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-3">Risiti #</th>
                  <th className="text-left px-4 py-3">Tarehe</th>
                  <th className="text-left px-4 py-3">Mteja &amp; Mkopo</th>
                  <th className="text-left px-4 py-3">Njia &amp; Maelezo</th>
                  <th className="text-right px-4 py-3">Mtaji</th>
                  <th className="text-right px-4 py-3">Riba / Adhabu</th>
                  <th className="text-right px-4 py-3">Aliyolipa</th>
                  <th className="text-right px-4 py-3">Salio Baada</th>
                  <th className="text-right px-4 py-3">Vitendo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visibleRepayments.map((rep) => {
                  const cust = customerMap.get(rep.customerId);
                  const loan = loanMap.get(rep.loanId);
                  return (
                    <tr key={rep.id} className="even:bg-slate-50/70 hover:bg-slate-100/70">
                      <td className="px-4 py-3 font-mono-num text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {rep.receiptNumber}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPeriodKey(null);
                            setSelectedDate(rep.paymentDate);
                          }}
                          title="Chuja risiti zote za tarehe hii"
                          className="text-slate-700 hover:text-emerald-800 hover:underline underline-offset-2 font-medium"
                        >
                          {formatDateSW(rep.paymentDate)}
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {cust?.fullName || 'Mteja'}
                        </div>
                        <div className="text-xs text-slate-600">
                          {[loan?.loanTypeName, cust?.phone].filter(Boolean).join(' · ')}
                        </div>
                        {loan && (
                          <div className="text-[11px] font-mono-num font-medium text-emerald-800 mt-0.5 whitespace-nowrap">
                            Mkopo: {formatDateSW(loan.startDate)} → {formatDateSW(loan.endDate)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <div className="font-medium">{getPaymentMethodLabel(rep.paymentMethod)}</div>
                        {rep.channelDetail && (
                          <div className="text-slate-600">{rep.channelDetail}</div>
                        )}
                        {rep.notes && (
                          <div className="text-slate-600 italic mt-0.5 max-w-[220px] truncate" title={rep.notes}>
                            {rep.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-slate-700 whitespace-nowrap">
                        {formatTZS(rep.principalPortion)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num whitespace-nowrap">
                        <div className="font-medium text-emerald-800">{formatTZS(rep.interestPortion)}</div>
                        {rep.penaltyPortion > 0 && (
                          <div className="text-[11px] text-amber-800">
                            +{formatTZS(rep.penaltyPortion)} adhabu
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                        {formatTZS(rep.amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-semibold text-red-700 whitespace-nowrap">
                        {formatTZS(rep.balanceAfter)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onViewReceipt(rep)}
                            title={
                              rep.paymentDate < today
                                ? 'Fungua risiti ya tarehe iliyopita na uchapishe tena'
                                : 'Fungua na chapisha risiti'
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Chapisha / Risiti</span>
                          </button>
                          {canManageRepayments && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteError(null);
                                setDeleteAdminPassword('');
                                setDeleteTarget(rep);
                              }}
                              title="Futa rejesho lililoingizwa kimakosa"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Futa</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Inline Delete Confirmation Modal */}
      {deleteTarget && deletePreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-red-50/70">
              <div className="flex items-center gap-2 text-red-800">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-bold">Futa Rejesho Lililoingizwa Kimakosa</h3>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setDeleteAdminPassword('');
                  setDeleteError(null);
                  setDeleteTarget(null);
                }}
                className="p-1 text-slate-500 hover:text-slate-800 rounded-lg disabled:opacity-50"
                aria-label="Funga"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700 leading-relaxed">
                Una uhakika unataka kufuta risiti{' '}
                <strong className="font-mono-num text-slate-900">
                  #{deleteTarget.receiptNumber}
                </strong>
                ? Hatua hii itaondoa rejesho hili kwenye mfumo na kusasisha salio la mkopo wa mteja moja kwa moja.
              </p>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Mteja:</span>
                  <span className="font-semibold text-slate-900">
                    {deletePreview.customer?.fullName || 'Mteja'}
                  </span>
                </div>
                {deletePreview.parentLoan && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Mkopo:</span>
                    <span className="font-medium text-slate-800">
                      {deletePreview.parentLoan.loanTypeName}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Tarehe ya Rejesho:</span>
                  <span className="font-medium text-slate-800">
                    {formatDateSW(deleteTarget.paymentDate)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Njia ya Malipo:</span>
                  <span className="font-medium text-slate-800">
                    {getPaymentMethodLabel(deleteTarget.paymentMethod)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-2 border-t border-slate-200">
                  <span className="text-slate-600 font-medium">Kiasi Kinachofutwa:</span>
                  <span className="font-mono-num font-bold text-red-700">
                    {formatTZS(deleteTarget.amount)}
                  </span>
                </div>
                {deletePreview.newBalance !== null && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600 font-medium">Salio Jipya Baada ya Kufuta:</span>
                    <span className="font-mono-num font-bold text-slate-900">
                      {formatTZS(deletePreview.newBalance)}
                    </span>
                  </div>
                )}
              </div>

              {deletePreview.willReopenLoan && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                  Mkopo huu ulikuwa umewekwa kama <strong>Umemalizika</strong>; baada ya kufuta rejesho hili utarudishwa kuwa <strong>Unaoendelea / Unadaiwa</strong>.
                </div>
              )}

              <AdminPasswordConfirmField
                inputId="receipt-delete-admin-password"
                value={deleteAdminPassword}
                onChange={(val) => {
                  setDeleteAdminPassword(val);
                  if (deleteError) setDeleteError(null);
                }}
                disabled={deleting}
                helperText="Kufuta risiti ya rejesho kunahitaji nenosiri (password) la Msimamizi Mkuu (Admin)."
                onSubmitEnter={() => void handleConfirmDelete()}
              />

              {deleteError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 font-medium">
                  {deleteError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => {
                    setDeleteAdminPassword('');
                    setDeleteError(null);
                    setDeleteTarget(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50"
                >
                  Ghairi
                </button>
                <button
                  type="button"
                  disabled={deleting || !deleteAdminPassword.trim()}
                  onClick={() => void handleConfirmDelete()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{deleting ? 'Inahakiki & Kufuta...' : 'Ndio, Futa Rejesho'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
