import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Download,
  Lock,
  PiggyBank,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  TrendingDown,
  TrendingUp,
  Unlock,
} from 'lucide-react';
import { CompanySettings, Loan, Repayment } from '../types';
import { formatDateSW, formatTZS, todayISO } from '../utils/finance';
import { TraPaymentMethod } from '../utils/traTax';
import {
  CAPITAL_SOURCE_PRESETS,
  CapitalInjection,
  CapitalPeriodType,
  CapitalSettings,
  CapitalStoreState,
  CapitalSummary,
  downloadCapitalCsv,
  formatCapitalPeriodLabel,
  getCapitalChannelLabel,
} from '../utils/capital';

interface CapitalManagementViewProps {
  company: CompanySettings;
  loans: Loan[];
  repayments: Repayment[];
  capitalStore: CapitalStoreState;
  capitalSummary: CapitalSummary;
  onSaveCapitalStore: (next: CapitalStoreState) => void;
  onOpenAccounting: () => void;
}

function makeCapitalId(): string {
  return `cap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

const AMOUNT_PRESETS = [1_000_000, 5_000_000, 10_000_000, 25_000_000];

export const CapitalManagementView: React.FC<CapitalManagementViewProps> = ({
  company,
  capitalStore,
  capitalSummary,
  onSaveCapitalStore,
  onOpenAccounting,
}) => {
  const today = todayISO();
  const currentYear = today.slice(0, 4);
  const currentMonth = today.slice(0, 7);

  // Add Capital form state
  const [periodType, setPeriodType] = useState<CapitalPeriodType>('month');
  const [periodMonth, setPeriodMonth] = useState(currentMonth);
  const [periodYear, setPeriodYear] = useState(currentYear);
  const [entryDate, setEntryDate] = useState(today);
  const [amountInput, setAmountInput] = useState('');
  const [channel, setChannel] = useState<TraPaymentMethod>('bank');
  const [source, setSource] = useState(CAPITAL_SOURCE_PRESETS[0]);
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  // Control settings local input for minimum reserve
  const [reserveInput, setReserveInput] = useState(String(capitalStore.settings.minimumReserve || 0));

  // Chart & breakdown mode
  const [breakdownMode, setBreakdownMode] = useState<CapitalPeriodType>('month');

  // History filters & inline delete confirm
  const [historyTypeFilter, setHistoryTypeFilter] = useState<'all' | CapitalPeriodType>('all');
  const [historyYearFilter, setHistoryYearFilter] = useState<string>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 4000);
  };

  const handlePeriodTypeChange = (nextType: CapitalPeriodType) => {
    setPeriodType(nextType);
    if (nextType === 'year') {
      if (source === 'Ongezeko la Mtaji wa Mwezi') {
        setSource('Ongezeko la Mtaji wa Mwaka');
      }
      if (!entryDate.startsWith(periodYear)) {
        setEntryDate(periodYear === currentYear ? today : `${periodYear}-01-01`);
      }
    } else {
      if (source === 'Ongezeko la Mtaji wa Mwaka') {
        setSource('Ongezeko la Mtaji wa Mwezi');
      }
      if (!entryDate.startsWith(periodMonth)) {
        setEntryDate(periodMonth === currentMonth ? today : `${periodMonth}-01`);
      }
    }
  };

  const handleMonthChange = (val: string) => {
    setPeriodMonth(val);
    if (/^\d{4}-\d{2}$/.test(val)) {
      setEntryDate(val === currentMonth ? today : `${val}-01`);
    }
  };

  const handleYearChange = (val: string) => {
    const cleaned = val.replace(/\D/g, '').slice(0, 4);
    setPeriodYear(cleaned);
    if (/^\d{4}$/.test(cleaned)) {
      setEntryDate(cleaned === currentYear ? today : `${cleaned}-01-01`);
    }
  };

  const handleAddCapital = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const parsedAmount = Math.round(Number(amountInput.replace(/,/g, '').trim()));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Weka kiasi halali cha mtaji (zaidi ya TZS 0).');
      return;
    }

    const activePeriodKey = periodType === 'year' ? periodYear.trim() : periodMonth.trim();
    if (periodType === 'year' && !/^\d{4}$/.test(activePeriodKey)) {
      setFormError('Weka mwaka sahihi wa tarakimu 4 (mfano: 2026).');
      return;
    }
    if (periodType === 'month' && !/^\d{4}-\d{2}$/.test(activePeriodKey)) {
      setFormError('Chagua mwezi na mwaka sahihi.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
      setFormError('Chagua tarehe sahihi ya uwekaji wa mtaji.');
      return;
    }

    const newItem: CapitalInjection = {
      id: makeCapitalId(),
      date: entryDate,
      periodType,
      periodKey: activePeriodKey,
      amount: parsedAmount,
      channel,
      source: source.trim() || CAPITAL_SOURCE_PRESETS[0],
      reference: reference.trim() || `CAP-${activePeriodKey}`,
      notes: notes.trim(),
      createdAt: new Date().toISOString(),
    };

    const nextStore: CapitalStoreState = {
      ...capitalStore,
      injections: [newItem, ...capitalStore.injections],
    };
    onSaveCapitalStore(nextStore);

    setAmountInput('');
    setReference('');
    setNotes('');
    flashNotice(
      `Mtaji wa ${formatTZS(parsedAmount)} umeongezwa kwa ${formatCapitalPeriodLabel(periodType, activePeriodKey)} na kuingizwa moja kwa moja kwenye Sheet za Uhasibu.`,
    );
  };

  const updateSettings = (patch: Partial<CapitalSettings>, successMsg?: string) => {
    const nextStore: CapitalStoreState = {
      ...capitalStore,
      settings: {
        ...capitalStore.settings,
        ...patch,
        settingsVersion: 2,
      },
    };
    onSaveCapitalStore(nextStore);
    if (successMsg) flashNotice(successMsg);
  };

  const handleSaveReserve = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = Math.max(0, Math.round(Number(reserveInput.replace(/,/g, '').trim()) || 0));
    setReserveInput(String(cleaned));
    updateSettings(
      { minimumReserve: cleaned },
      `Kiwango cha chini cha tahadhari kimewekwa kuwa ${formatTZS(cleaned)}.`,
    );
  };

  const handleDeleteInjection = (id: string) => {
    const target = capitalStore.injections.find((i) => i.id === id);
    const nextStore: CapitalStoreState = {
      ...capitalStore,
      injections: capitalStore.injections.filter((i) => i.id !== id),
    };
    onSaveCapitalStore(nextStore);
    setConfirmDeleteId(null);
    if (target) {
      flashNotice(`Rekodi ya mtaji ya ${formatTZS(target.amount)} imeondolewa.`);
    }
  };

  const availableYears = useMemo(() => {
    const years = new Set<string>([currentYear]);
    capitalStore.injections.forEach((i) => years.add(i.periodKey.slice(0, 4)));
    capitalSummary.byYear.forEach((r) => years.add(r.periodKey));
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [capitalStore.injections, capitalSummary.byYear, currentYear]);

  const filteredInjections = useMemo(() => {
    return [...capitalStore.injections]
      .filter((i) => (historyTypeFilter === 'all' ? true : i.periodType === historyTypeFilter))
      .filter((i) => (historyYearFilter === 'all' ? true : i.periodKey.startsWith(historyYearFilter)))
      .sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [capitalStore.injections, historyTypeFilter, historyYearFilter]);

  const breakdownRows = breakdownMode === 'year' ? capitalSummary.byYear : capitalSummary.byMonth;

  const chartData = useMemo(() => {
    return [...breakdownRows]
      .slice(0, 12)
      .reverse()
      .map((r) => ({
        name: r.label,
        'Mtaji Uliowekwa': r.capitalAdded,
        'Mikopo Iliyotolewa': r.loansDisbursed,
        'Principal Iliorudishwa': r.principalRecovered,
      }));
  }, [breakdownRows]);

  const healthPct = useMemo(() => {
    if (capitalSummary.poolAdditions <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((capitalSummary.availableCapital / capitalSummary.poolAdditions) * 100)));
  }, [capitalSummary.availableCapital, capitalSummary.poolAdditions]);

  const floorMarkerPct = useMemo(() => {
    if (capitalSummary.poolAdditions <= 0 || capitalSummary.minimumReserve <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((capitalSummary.minimumReserve / capitalSummary.poolAdditions) * 100)));
  }, [capitalSummary.minimumReserve, capitalSummary.poolAdditions]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold text-slate-900">Mtaji wa Mikopo & Udhibiti</h2>
            {capitalSummary.isBlockingLoans ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-red-100 text-red-800 border border-red-300">
                <Lock className="w-3.5 h-3.5" />
                MIKOPO IMESIMAMISHWA
              </span>
            ) : !capitalSummary.settings.enforceCapitalLimit ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-300">
                <Unlock className="w-3.5 h-3.5" />
                Udhibiti Umezimwa
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5" />
                Mikopo Inaruhusiwa
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 mt-1">
            Simamia mtaji wa kutolea mikopo kwa kila mwaka au mwezi. Mtaji ukishuka au kufikia kiwango cha chini, mikopo mipya haitatoka hadi mtaji uongezwe.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenAccounting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-700" />
            Sheet za Uhasibu
          </button>
          <button
            type="button"
            onClick={() => downloadCapitalCsv(company, capitalSummary, capitalStore)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            Pakua CSV
          </button>
        </div>
      </div>

      {/* Feedback Notice */}
      {notice && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          <span>{notice}</span>
        </div>
      )}

      {/* Critical Stop Banner */}
      {capitalSummary.isBlockingLoans && (
        <div className="p-4 rounded-xl bg-red-50 border-2 border-red-300 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <div className="text-sm text-red-900 space-y-1">
            <div className="font-bold">
              MIKOPO IMESIMAMISHWA HADI MTAJI UONGEZEKE
            </div>
            <p className="text-xs leading-relaxed text-red-800">
              Mtaji uliopo sasa ni <strong className="font-mono-num">{formatTZS(capitalSummary.availableCapital)}</strong>, ambao umefikia au umeshuka chini ya kiwango cha chini cha tahadhari (<strong className="font-mono-num">{formatTZS(capitalSummary.minimumReserve)}</strong>).
              Maombi yote ya mtandaoni, usajili wa mikopo mipya, na mikopo ya ziada yamezuiwa moja kwa moja hadi uongeze mtaji hapa chini.
            </p>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Mtaji Uliowekwa</span>
            <PiggyBank className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-xl font-bold font-mono-num text-slate-900">
            {formatTZS(capitalSummary.totalInjected)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Rekodi {capitalStore.injections.length} za uwekezaji
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Mikopo Iliyotolewa</span>
            <TrendingDown className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-xl font-bold font-mono-num text-slate-900">
            {formatTZS(capitalSummary.totalDisbursed)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Matumizi ya mfuko: {capitalSummary.utilizationPct}%
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Marejesho Yaliyoongeza Mtaji</span>
            <TrendingUp className="w-4 h-4 text-sky-600" />
          </div>
          <div className="mt-2 text-xl font-bold font-mono-num text-slate-900">
            {formatTZS(capitalSummary.repaymentsAddedToCapital)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Mtaji: <span className="font-mono-num font-medium">{formatTZS(capitalSummary.principalRecovered)}</span>
            {' · '}
            Riba/Adhabu: <span className="font-mono-num font-medium">{formatTZS(capitalSummary.interestAndPenaltyEarned)}</span>
          </div>
        </div>

        <div
          className={`rounded-xl p-4 border-2 ${
            capitalSummary.isBelowMinimum
              ? 'bg-red-50 border-red-300'
              : 'bg-emerald-50 border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                capitalSummary.isBelowMinimum ? 'text-red-800' : 'text-emerald-800'
              }`}
            >
              Mtaji Uliopo Sasa
            </span>
            {capitalSummary.isBelowMinimum ? (
              <Lock className="w-4 h-4 text-red-700" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
            )}
          </div>
          <div
            className={`mt-2 text-xl font-bold font-mono-num ${
              capitalSummary.isBelowMinimum ? 'text-red-900' : 'text-emerald-950'
            }`}
          >
            {formatTZS(capitalSummary.availableCapital)}
          </div>
          <div
            className={`mt-1 text-[11px] font-medium ${
              capitalSummary.isBelowMinimum ? 'text-red-700' : 'text-emerald-800'
            }`}
          >
            Unaweza kutoa hadi: <span className="font-mono-num font-bold">{formatTZS(capitalSummary.lendableAboveFloor)}</span>
          </div>
        </div>
      </div>

      {/* Capital Gauge & Formula Breakdown */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-900">Hali ya Mfuko wa Mikopo</span>
          <span className="text-slate-600">
            Kiwango cha Chini: <strong className="font-mono-num text-slate-900">{formatTZS(capitalSummary.minimumReserve)}</strong>
            {' · '}
            Unachoruhusiwa Kutoa: <strong className="font-mono-num text-emerald-800">{formatTZS(capitalSummary.lendableAboveFloor)}</strong>
          </span>
        </div>

        <div className="relative h-4 w-full rounded-full bg-slate-100 overflow-hidden border border-slate-200">
          <div
            className={`h-full transition-all duration-300 ${
              capitalSummary.isBelowMinimum ? 'bg-red-600' : 'bg-emerald-600'
            }`}
            style={{ width: `${healthPct}%` }}
          />
          {floorMarkerPct > 0 && floorMarkerPct < 100 && (
            <div
              title={`Kiwango cha Chini: ${formatTZS(capitalSummary.minimumReserve)}`}
              className="absolute top-0 bottom-0 w-0.5 bg-slate-900"
              style={{ left: `${floorMarkerPct}%` }}
            />
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Fedha Taslimu (Cash)</div>
            <div className="font-bold font-mono-num text-slate-900 mt-0.5">
              {formatTZS(capitalSummary.totalInjectedByChannel.cash)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Akaunti ya Benki</div>
            <div className="font-bold font-mono-num text-slate-900 mt-0.5">
              {formatTZS(capitalSummary.totalInjectedByChannel.bank)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Mitandao ya Simu</div>
            <div className="font-bold font-mono-num text-slate-900 mt-0.5">
              {formatTZS(capitalSummary.totalInjectedByChannel.mobile_money)}
            </div>
          </div>
        </div>
      </div>

      {/* Add Capital Form + Control Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Add Capital Form */}
        <form
          onSubmit={handleAddCapital}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-700" />
              <h3 className="text-sm font-bold text-slate-900">Ongeza Mtaji kwa Kipindi Husika</h3>
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => handlePeriodTypeChange('month')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                  periodType === 'month'
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Kwa Mwezi
              </button>
              <button
                type="button"
                onClick={() => handlePeriodTypeChange('year')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                  periodType === 'year'
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Kwa Mwaka
              </button>
            </div>
          </div>

          {formError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {periodType === 'month' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mwezi & Mwaka Husika
                </label>
                <input
                  type="month"
                  value={periodMonth}
                  onChange={(e) => handleMonthChange(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mwaka Husika
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={periodYear}
                  onChange={(e) => handleYearChange(e.target.value)}
                  placeholder="mfano: 2026"
                  required
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tarehe ya Kuweka Mtaji
              </label>
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kiasi cha Mtaji (TZS)
              </label>
              <input
                type="number"
                min={1}
                step={1}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="mfano: 10000000"
                required
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {AMOUNT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountInput(String(preset))}
                    className="px-2 py-0.5 text-[11px] font-mono-num font-semibold rounded bg-slate-100 text-slate-700 hover:bg-emerald-100 hover:text-emerald-900 border border-slate-200"
                  >
                    +{(preset / 1_000_000).toFixed(0)}M
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Njia ya Kuingiza Fedha
              </label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as TraPaymentMethod)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="bank">Akaunti ya Benki (1020)</option>
                <option value="cash">Fedha Taslimu (1010)</option>
                <option value="mobile_money">Mitandao ya Simu (1030)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Chanzo cha Mtaji
              </label>
              <select
                value={CAPITAL_SOURCE_PRESETS.includes(source) ? source : 'custom'}
                onChange={(e) => {
                  if (e.target.value !== 'custom') setSource(e.target.value);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {CAPITAL_SOURCE_PRESETS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Namba ya Rejea / Risiti (Hiari)
              </label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="mfano: DEP-2026-01"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Maelezo ya Ziada (Hiari)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="mfano: Mtaji wa robo ya kwanza ya mwaka"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-slate-500">
              Inasawazishwa moja kwa moja kwenye Sheet za Uhasibu (Dr {channel === 'cash' ? '1010' : channel === 'mobile_money' ? '1030' : '1020'} / Cr 3010).
            </span>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              Hifadhi Ongezeko la Mtaji
            </button>
          </div>
        </form>

        {/* Control Rules */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <SlidersHorizontal className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-bold text-slate-900">Mipangilio ya Udhibiti wa Mikopo</h3>
          </div>

          <label className="flex items-start gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={capitalStore.settings.enforceCapitalLimit}
              onChange={(e) =>
                updateSettings(
                  { enforceCapitalLimit: e.target.checked },
                  e.target.checked
                    ? 'Udhibiti wa mtaji umewashwa: mikopo itazuiwa mtaji ukishuka.'
                    : 'Udhibiti wa mtaji umezimwa kwa muda.',
                )
              }
              className="mt-0.5 w-4 h-4 accent-emerald-700 rounded"
            />
            <div className="text-xs">
              <div className="font-bold text-slate-900">Zuia mikopo mtaji ukishuka</div>
              <div className="text-slate-600 mt-0.5">
                Ikiwashwa, mikopo mipya na maombi ya mtandaoni hayataidhinishwa iwapo mtaji uliopo utashuka au kufikia kiwango cha chini.
              </div>
            </div>
          </label>

          <form onSubmit={handleSaveReserve} className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Kiwango cha Chini cha Tahadhari (TZS)
            </label>
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                step={1}
                value={reserveInput}
                onChange={(e) => setReserveInput(e.target.value)}
                className="flex-1 px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                Hifadhi
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Mfano: Ukiweka 500,000, mikopo itasimama mara tu mtaji uliopo utakapofikia TZS 500,000 au chini yake.
            </p>
          </form>

          <div className="space-y-2.5 pt-2 border-t border-slate-200">
            <div className="text-xs font-bold text-slate-800">Kanuni ya Kukokotoa Mtaji Uliopo</div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={capitalStore.settings.includePrincipalRecovered}
                onChange={(e) => updateSettings({ includePrincipalRecovered: e.target.checked })}
                className="mt-0.5 w-4 h-4 accent-emerald-700 rounded"
              />
              <span>
                Jumuisha mtaji uliorudishwa (<strong className="font-mono-num">+{formatTZS(capitalSummary.principalRecovered)}</strong>)
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={capitalStore.settings.includeInterestEarned}
                onChange={(e) => updateSettings({ includeInterestEarned: e.target.checked })}
                className="mt-0.5 w-4 h-4 accent-emerald-700 rounded"
              />
              <span>
                Jumuisha riba & adhabu zilizokusanywa (<strong className="font-mono-num">+{formatTZS(capitalSummary.interestAndPenaltyEarned)}</strong>)
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={capitalStore.settings.subtractOperatingOutflows}
                onChange={(e) => updateSettings({ subtractOperatingOutflows: e.target.checked })}
                className="mt-0.5 w-4 h-4 accent-emerald-700 rounded"
              />
              <span>
                Punguza matumizi yaliyolipwa: Mishahara, Ofisi & VAT (<strong className="font-mono-num">-{formatTZS(capitalSummary.operatingOutflowsPaid)}</strong>)
              </span>
            </label>
          </div>
        </div>
      </div>

      {/* Period Chart & Summary Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-emerald-700" />
            <h3 className="text-sm font-bold text-slate-900">
              Mlinganisho wa Mtaji & Mikopo ({breakdownMode === 'year' ? 'Kwa Mwaka' : 'Kwa Mwezi'})
            </h3>
          </div>
          <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => setBreakdownMode('month')}
              className={`px-3 py-1 rounded-md text-xs font-semibold ${
                breakdownMode === 'month'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mwezi
            </button>
            <button
              type="button"
              onClick={() => setBreakdownMode('year')}
              className={`px-3 py-1 rounded-md text-xs font-semibold ${
                breakdownMode === 'year'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mwaka
            </button>
          </div>
        </div>

        {chartData.length > 0 ? (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickFormatter={(v) =>
                    v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v)
                  }
                />
                <Tooltip
                  formatter={(value) => formatTZS(Number(value) || 0)}
                  contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#cbd5e1' }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Mtaji Uliowekwa" fill="#047857" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Mikopo Iliyotolewa" fill="#d97706" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Principal Iliorudishwa" fill="#0284c7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="py-8 text-center text-xs text-slate-500">
            Hakuna miamala ya mtaji au mikopo bado. Ongeza mtaji hapo juu ili kuona grafu.
          </div>
        )}

        {breakdownRows.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5">Kipindi</th>
                  <th className="text-right px-4 py-2.5">Mtaji Uliowekwa</th>
                  <th className="text-right px-4 py-2.5">Mikopo Iliyotolewa</th>
                  <th className="text-right px-4 py-2.5">Principal Iliorudishwa</th>
                  <th className="text-right px-4 py-2.5">Riba & Adhabu</th>
                  <th className="text-right px-4 py-2.5">Matumizi Yaliyolipwa</th>
                  <th className="text-right px-4 py-2.5">Mabadiliko Halisi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {breakdownRows.map((row) => (
                  <tr key={row.periodKey} className="even:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                      {row.label}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-emerald-800 font-medium">
                      {formatTZS(row.capitalAdded)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-amber-800">
                      {formatTZS(row.loansDisbursed)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-sky-800">
                      {formatTZS(row.principalRecovered)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-slate-700">
                      {formatTZS(row.interestAndPenalty)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-slate-600">
                      {formatTZS(row.operatingOutflows)}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono-num font-bold ${
                        row.netMovement >= 0 ? 'text-emerald-800' : 'text-red-700'
                      }`}
                    >
                      {row.netMovement >= 0 ? '+' : ''}
                      {formatTZS(row.netMovement)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Capital Injections History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">
            Historia ya Ongezeko la Mtaji ({filteredInjections.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={historyTypeFilter}
              onChange={(e) => setHistoryTypeFilter(e.target.value as 'all' | CapitalPeriodType)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">Vipindi Vyote</option>
              <option value="month">Kwa Mwezi</option>
              <option value="year">Kwa Mwaka</option>
            </select>
            <select
              value={historyYearFilter}
              onChange={(e) => setHistoryYearFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">Miaka Yote</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  Mwaka {yr}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredInjections.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Hakuna rekodi za ongezeko la mtaji kwa kichujio hiki. Tumia fomu ya &ldquo;Ongeza Mtaji kwa Kipindi Husika&rdquo; hapo juu.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-3">Tarehe</th>
                  <th className="text-left px-4 py-3">Kipindi</th>
                  <th className="text-left px-4 py-3">Chanzo & Maelezo</th>
                  <th className="text-left px-4 py-3">Njia</th>
                  <th className="text-left px-4 py-3">Rejea</th>
                  <th className="text-right px-4 py-3">Kiasi</th>
                  <th className="text-right px-4 py-3">Hatua</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredInjections.map((inj) => (
                  <tr key={inj.id} className="even:bg-slate-50/70 hover:bg-slate-100/70">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                      {formatDateSW(inj.date)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded font-semibold ${
                          inj.periodType === 'year'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {formatCapitalPeriodLabel(inj.periodType, inj.periodKey)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{inj.source}</div>
                      {inj.notes && <div className="text-slate-500 mt-0.5">{inj.notes}</div>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                      {getCapitalChannelLabel(inj.channel)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-mono-num text-slate-600">
                      {inj.reference || '-'}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap font-mono-num font-bold text-emerald-800">
                      {formatTZS(inj.amount)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {confirmDeleteId === inj.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteInjection(inj.id)}
                            className="px-2 py-1 text-[11px] font-bold text-white bg-red-600 rounded hover:bg-red-700"
                          >
                            Thibitisha
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-200 rounded hover:bg-slate-300"
                          >
                            Ghairi
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(inj.id)}
                          title="Futa rekodi ya mtaji"
                          className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
