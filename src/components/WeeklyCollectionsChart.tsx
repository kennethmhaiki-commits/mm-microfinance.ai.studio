import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, TrendingUp } from 'lucide-react';
import { Repayment } from '../types';
import { formatDateSW, formatTZS, getPeriodBounds, todayISO } from '../utils/finance';

interface WeeklyCollectionsChartProps {
  repayments: Repayment[];
  onOpenCollections?: () => void;
}

interface DayComparisonDatum {
  dayShort: string;
  dayFull: string;
  thisWeekDate: string;
  lastWeekDate: string;
  thisWeekAmount: number;
  lastWeekAmount: number;
  thisWeekCount: number;
  lastWeekCount: number;
}

const WEEK_DAYS_SW = [
  { short: 'Jtat', full: 'Jumatatu' },
  { short: 'Jnn', full: 'Jumanne' },
  { short: 'Jtn', full: 'Jumatano' },
  { short: 'Alh', full: 'Alhamisi' },
  { short: 'Ijm', full: 'Ijumaa' },
  { short: 'Jms', full: 'Jumamosi' },
  { short: 'Jpl', full: 'Jumapili' },
];

function addDaysISO(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate(),
  ).padStart(2, '0')}`;
}

function formatCompactTZS(val: number): string {
  const n = Math.round(val);
  if (n === 0) return '0';
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${m % 1 === 0 ? m.toFixed(0) : m.toFixed(1)}M`;
  }
  if (n >= 1_000) {
    const k = n / 1_000;
    return `${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}K`;
  }
  return String(n);
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: DayComparisonDatum;
  }>;
}

const WeeklyTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const d = payload[0].payload;
  const diff = d.thisWeekAmount - d.lastWeekAmount;

  return (
    <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-lg p-3.5 text-xs space-y-2 min-w-[230px]">
      <div className="font-bold text-slate-900 border-b border-slate-100 pb-1.5">
        {d.dayFull}
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 text-slate-700">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
          <span>Wiki Hii ({formatDateSW(d.thisWeekDate)})</span>
        </div>
        <span className="font-mono-num font-bold text-emerald-700">
          {formatTZS(d.thisWeekAmount)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 text-slate-600">
          <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 inline-block" />
          <span>Wiki Iliyopita ({formatDateSW(d.lastWeekDate)})</span>
        </div>
        <span className="font-mono-num font-semibold text-indigo-700">
          {formatTZS(d.lastWeekAmount)}
        </span>
      </div>
      <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-3 text-[11px]">
        <span className="text-slate-500">
          Risiti: {d.thisWeekCount} vs {d.lastWeekCount}
        </span>
        <span
          className={`font-mono-num font-semibold ${
            diff > 0
              ? 'text-emerald-700'
              : diff < 0
                ? 'text-rose-700'
                : 'text-slate-600'
          }`}
        >
          {diff > 0 ? `+${formatTZS(diff)}` : diff < 0 ? `-${formatTZS(Math.abs(diff))}` : 'Sawa'}
        </span>
      </div>
    </div>
  );
};

export const WeeklyCollectionsChart: React.FC<WeeklyCollectionsChartProps> = ({
  repayments,
  onOpenCollections,
}) => {
  const [chartMode, setChartMode] = useState<'area' | 'bar'>('area');
  const today = todayISO();
  const bounds = useMemo(() => getPeriodBounds(today), [today]);
  const lastWeekStart = useMemo(() => addDaysISO(bounds.weekStart, -7), [bounds.weekStart]);
  const lastWeekEnd = useMemo(() => addDaysISO(bounds.weekStart, -1), [bounds.weekStart]);

  const { chartData, thisWeekTotal, lastWeekTotal, thisWeekCount, lastWeekCount, bestDay } =
    useMemo(() => {
      const days: DayComparisonDatum[] = WEEK_DAYS_SW.map((dayMeta, idx) => ({
        dayShort: dayMeta.short,
        dayFull: dayMeta.full,
        thisWeekDate: addDaysISO(bounds.weekStart, idx),
        lastWeekDate: addDaysISO(lastWeekStart, idx),
        thisWeekAmount: 0,
        lastWeekAmount: 0,
        thisWeekCount: 0,
        lastWeekCount: 0,
      }));

      const thisMap = new Map<string, DayComparisonDatum>();
      const lastMap = new Map<string, DayComparisonDatum>();
      for (const item of days) {
        thisMap.set(item.thisWeekDate, item);
        lastMap.set(item.lastWeekDate, item);
      }

      for (const r of repayments) {
        if (!r.paymentDate) continue;
        const tTarget = thisMap.get(r.paymentDate);
        if (tTarget) {
          tTarget.thisWeekAmount += r.amount || 0;
          tTarget.thisWeekCount += 1;
        }
        const lTarget = lastMap.get(r.paymentDate);
        if (lTarget) {
          lTarget.lastWeekAmount += r.amount || 0;
          lTarget.lastWeekCount += 1;
        }
      }

      let totalThis = 0;
      let totalLast = 0;
      let countThis = 0;
      let countLast = 0;
      let topDay: DayComparisonDatum | null = null;

      for (const d of days) {
        totalThis += d.thisWeekAmount;
        totalLast += d.lastWeekAmount;
        countThis += d.thisWeekCount;
        countLast += d.lastWeekCount;
        if (!topDay || d.thisWeekAmount > topDay.thisWeekAmount) {
          topDay = d;
        }
      }

      return {
        chartData: days,
        thisWeekTotal: totalThis,
        lastWeekTotal: totalLast,
        thisWeekCount: countThis,
        lastWeekCount: countLast,
        bestDay: topDay && topDay.thisWeekAmount > 0 ? topDay : null,
      };
    }, [repayments, bounds.weekStart, lastWeekStart]);

  const diffAmount = thisWeekTotal - lastWeekTotal;
  const pctChange =
    lastWeekTotal > 0
      ? Math.round(((thisWeekTotal - lastWeekTotal) / lastWeekTotal) * 1000) / 10
      : thisWeekTotal > 0
        ? 100
        : 0;

  return (
    <section className="bg-white/70 backdrop-blur-[1.5px] border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-6 py-4 bg-gradient-to-r from-emerald-50/70 via-white/70 to-indigo-50/60 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Mwenendo wa Marejesho: Wiki Hii vs Wiki Iliyopita
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Wiki hii ({formatDateSW(bounds.weekStart)} – {formatDateSW(bounds.weekEnd)}) kulinganisha na wiki iliyopita ({formatDateSW(lastWeekStart)} – {formatDateSW(lastWeekEnd)})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
            role="tablist"
            aria-label="Aina ya chati ya marejesho ya wiki"
          >
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'area'}
              onClick={() => setChartMode('area')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                chartMode === 'area'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mwenendo (Mstari)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'bar'}
              onClick={() => setChartMode('bar')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                chartMode === 'bar'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pau (Bars)
            </button>
          </div>

          {onOpenCollections && (
            <button
              type="button"
              onClick={onOpenCollections}
              className="px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
            >
              Marejesho &amp; Risiti
            </button>
          )}
        </div>
      </div>

      {/* Comparison KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70">
        <div className="px-6 py-3.5">
          <div className="text-xs text-slate-500">Makusanyo Wiki Hii</div>
          <div className="mt-1 text-lg font-bold font-mono-num text-emerald-700">
            {formatTZS(thisWeekTotal)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono-num">
            Risiti {thisWeekCount}
          </div>
        </div>

        <div className="px-6 py-3.5">
          <div className="text-xs text-slate-500">Makusanyo Wiki Iliyopita</div>
          <div className="mt-1 text-lg font-bold font-mono-num text-indigo-700">
            {formatTZS(lastWeekTotal)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono-num">
            Risiti {lastWeekCount}
          </div>
        </div>

        <div className="px-6 py-3.5">
          <div className="text-xs text-slate-500">Tofauti na Mwenendo</div>
          <div
            className={`mt-1 text-lg font-bold font-mono-num inline-flex items-center gap-1 ${
              diffAmount > 0
                ? 'text-emerald-700'
                : diffAmount < 0
                  ? 'text-rose-700'
                  : 'text-slate-700'
            }`}
          >
            {diffAmount > 0 ? (
              <ArrowUpRight className="w-4 h-4 shrink-0" />
            ) : diffAmount < 0 ? (
              <ArrowDownRight className="w-4 h-4 shrink-0" />
            ) : null}
            <span>
              {diffAmount > 0 ? '+' : ''}
              {pctChange}%
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono-num">
            {diffAmount >= 0
              ? `+${formatTZS(diffAmount)}`
              : `-${formatTZS(Math.abs(diffAmount))}`}
          </div>
        </div>

        <div className="px-6 py-3.5">
          <div className="text-xs text-slate-500">Siku Bora Wiki Hii</div>
          <div className="mt-1 text-lg font-bold text-slate-900">
            {bestDay ? bestDay.dayFull : '—'}
          </div>
          <div className="mt-0.5 text-xs text-emerald-700 font-mono-num font-medium">
            {bestDay ? formatTZS(bestDay.thisWeekAmount) : 'Hakuna rejesho wiki hii bado'}
          </div>
        </div>
      </div>

      {/* Recharts Container */}
      <div className="p-5 sm:p-6">
        <div className="h-[290px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartMode === 'area' ? (
              <AreaChart
                data={chartData}
                margin={{ top: 12, right: 16, left: 4, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="thisWeekFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="lastWeekFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="dayShort"
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatCompactTZS}
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={52}
                />
                <Tooltip content={<WeeklyTooltip />} />
                <Legend
                  wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                />
                <Area
                  type="monotone"
                  dataKey="lastWeekAmount"
                  name="Wiki Iliyopita"
                  stroke="#6366f1"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  fill="url(#lastWeekFill)"
                  activeDot={{ r: 5 }}
                />
                <Area
                  type="monotone"
                  dataKey="thisWeekAmount"
                  name="Wiki Hii"
                  stroke="#059669"
                  strokeWidth={2.5}
                  fill="url(#thisWeekFill)"
                  activeDot={{ r: 6 }}
                />
              </AreaChart>
            ) : (
              <BarChart
                data={chartData}
                margin={{ top: 12, right: 16, left: 4, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="dayShort"
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatCompactTZS}
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={52}
                />
                <Tooltip content={<WeeklyTooltip />} />
                <Legend
                  wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                />
                <Bar
                  dataKey="lastWeekAmount"
                  name="Wiki Iliyopita"
                  fill="#818cf8"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="thisWeekAmount"
                  name="Wiki Hii"
                  fill="#059669"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
};
