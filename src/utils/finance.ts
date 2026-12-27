import {
  CompanySettings,
  Customer,
  InstallmentItem,
  InterestType,
  Loan,
  LoanCalculationResult,
  MessageLog,
  PaymentMethod,
  Repayment,
  RepaymentFrequency,
  RepaymentReminderQueueItem,
  TomorrowReminderItem,
} from '../types';
import { getEffectiveExportLogoSrc } from './companyLogo';

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function tomorrowISO(baseDateStr: string = todayISO()): string {
  const parts = baseDateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) {
    const dt = new Date();
    dt.setDate(dt.getDate() + 1);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() + 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function addPeriods(
  startDateStr: string,
  frequency: RepaymentFrequency,
  count: number,
): string {
  const parts = startDateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) {
    return todayISO();
  }
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  if (frequency === 'weekly') {
    date.setDate(date.getDate() + count * 7);
  } else {
    const targetMonth = date.getMonth() + count;
    const day = date.getDate();
    date.setMonth(targetMonth);
    if (date.getDate() !== day) {
      date.setDate(0);
    }
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function calculateLoan(
  principalInput: number,
  interestType: InterestType,
  interestValueInput: number,
  frequency: RepaymentFrequency,
  durationInput: number,
  startDate: string,
): LoanCalculationResult {
  const principal = Math.max(0, Math.round(principalInput));
  const durationCount = Math.max(1, Math.round(durationInput));
  const interestValue = Math.max(0, Number(interestValueInput) || 0);

  const schedule: InstallmentItem[] = [];
  let totalInterest = 0;

  if (interestType === 'flat') {
    totalInterest = Math.round(principal * (interestValue / 100));
    const perPrincipal = Math.floor(principal / durationCount);
    const perInterest = Math.floor(totalInterest / durationCount);
    let remP = principal;
    let remI = totalInterest;

    for (let i = 1; i <= durationCount; i++) {
      const pDue = i === durationCount ? remP : perPrincipal;
      const iDue = i === durationCount ? remI : perInterest;
      remP -= pDue;
      remI -= iDue;
      schedule.push({
        periodNumber: i,
        dueDate: addPeriods(startDate, frequency, i),
        principalDue: pDue,
        interestDue: iDue,
        totalDue: pDue + iDue,
        remainingPrincipalAfter: Math.max(0, remP),
      });
    }
  } else if (interestType === 'fixed_amount') {
    totalInterest = Math.round(interestValue);
    const perPrincipal = Math.floor(principal / durationCount);
    const perInterest = Math.floor(totalInterest / durationCount);
    let remP = principal;
    let remI = totalInterest;

    for (let i = 1; i <= durationCount; i++) {
      const pDue = i === durationCount ? remP : perPrincipal;
      const iDue = i === durationCount ? remI : perInterest;
      remP -= pDue;
      remI -= iDue;
      schedule.push({
        periodNumber: i,
        dueDate: addPeriods(startDate, frequency, i),
        principalDue: pDue,
        interestDue: iDue,
        totalDue: pDue + iDue,
        remainingPrincipalAfter: Math.max(0, remP),
      });
    }
  } else {
    // Reducing balance: rate per period
    const ratePerPeriod = interestValue / 100;
    const perPrincipal = Math.floor(principal / durationCount);
    let remP = principal;

    for (let i = 1; i <= durationCount; i++) {
      const pDue = i === durationCount ? remP : perPrincipal;
      const iDue = Math.round(remP * ratePerPeriod);
      totalInterest += iDue;
      remP -= pDue;
      schedule.push({
        periodNumber: i,
        dueDate: addPeriods(startDate, frequency, i),
        principalDue: pDue,
        interestDue: iDue,
        totalDue: pDue + iDue,
        remainingPrincipalAfter: Math.max(0, remP),
      });
    }
  }

  const totalPayable = principal + totalInterest;
  const installmentAmount =
    schedule.length > 0 ? Math.round(totalPayable / durationCount) : totalPayable;
  const endDate = addPeriods(startDate, frequency, durationCount);

  return {
    principal,
    totalInterest,
    totalPayable,
    installmentAmount,
    endDate,
    schedule,
  };
}

export function formatTZS(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  return `Tsh ${rounded.toLocaleString('en-US')}`;
}

export function formatDateSW(dateStr: string): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return dateStr;
  const months = [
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
  const monthLabel = months[parts[1] - 1] || String(parts[1]).padStart(2, '0');
  return `${String(parts[2]).padStart(2, '0')} ${monthLabel} ${parts[0]}`;
}

export function normalizeTzPhone(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.startsWith('002550') && digits.length === 15) return `255${digits.slice(5)}`;
  if (digits.startsWith('00255') && digits.length >= 14) return digits.slice(2);
  if (digits.startsWith('2550') && digits.length >= 13) return `255${digits.slice(4)}`;
  if (digits.startsWith('255') && digits.length >= 12) return digits;
  if (digits.startsWith('0') && digits.length >= 10) return `255${digits.slice(1)}`;
  if (digits.length === 9 && (digits.startsWith('7') || digits.startsWith('6'))) {
    return `255${digits}`;
  }
  return digits;
}

export function normalizeTzSmsPhone(phone: string): string {
  const normalized = normalizeTzPhone(phone);
  return /^255[67]\d{8}$/.test(normalized) ? normalized : '';
}

export function isValidTzSmsPhone(phone: string): boolean {
  return Boolean(normalizeTzSmsPhone(phone));
}

export function buildAutoSmsLogPrefix(
  loanId: string,
  periodNumber: number,
  gatewayReference?: string,
): string {
  const refPart = gatewayReference ? `|Ref:${gatewayReference}` : '';
  return `[AUTO-24H:${loanId}#${periodNumber}${refPart}]`;
}

export function getLoanPaidTotal(loan: Loan): number {
  return (
    (loan.totalPaidPrincipal || 0) +
    (loan.totalPaidInterest || 0) +
    (loan.totalPaidPenalty || 0)
  );
}

export function getLoanRemainingBalance(loan: Loan): number {
  return Math.max(0, (loan.totalDue || 0) - getLoanPaidTotal(loan));
}

export function getPeriodBounds(refDateStr: string = todayISO()) {
  const [y, m, d] = refDateStr.split('-').map(Number);
  const ref = new Date(y, m - 1, d);

  // Day
  const dayStart = refDateStr;
  const dayEnd = refDateStr;

  // Week (Monday - Sunday)
  const dayOfWeek = ref.getDay(); // 0 = Sun, 1 = Mon
  const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const weekStartD = new Date(ref);
  weekStartD.setDate(ref.getDate() + diffToMon);
  const weekEndD = new Date(weekStartD);
  weekEndD.setDate(weekStartD.getDate() + 6);

  // Month
  const monthStartD = new Date(y, m - 1, 1);
  const monthEndD = new Date(y, m, 0);

  // Year
  const yearStart = `${y}-01-01`;
  const yearEnd = `${y}-12-31`;

  const toISO = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

  return {
    dayStart,
    dayEnd,
    weekStart: toISO(weekStartD),
    weekEnd: toISO(weekEndD),
    monthStart: toISO(monthStartD),
    monthEnd: toISO(monthEndD),
    yearStart,
    yearEnd,
  };
}

export function isDateInRange(dateStr: string, start: string, end: string): boolean {
  return dateStr >= start && dateStr <= end;
}

export interface InstallmentStatusRow {
  loan: Loan;
  periodNumber: number;
  dueDate: string;
  principalDue: number;
  interestDue: number;
  totalDue: number;
  paidAmount: number;
  remainingAmount: number;
  state: 'paid' | 'partial' | 'pending' | 'overdue';
}

export function getLoanInstallmentsWithStatus(loan: Loan): InstallmentStatusRow[] {
  const calc = calculateLoan(
    loan.principal,
    loan.interestType,
    loan.interestValue,
    loan.frequency,
    loan.durationCount,
    loan.startDate,
  );
  let remainingPaidPool =
    (loan.totalPaidPrincipal || 0) + (loan.totalPaidInterest || 0);
  const today = todayISO();

  return calc.schedule.map((item) => {
    const paidForRow = Math.min(item.totalDue, Math.max(0, remainingPaidPool));
    remainingPaidPool -= paidForRow;
    const rem = Math.max(0, item.totalDue - paidForRow);

    let state: InstallmentStatusRow['state'] = 'pending';
    if (rem === 0) {
      state = 'paid';
    } else if (paidForRow > 0) {
      state = item.dueDate < today ? 'overdue' : 'partial';
    } else if (item.dueDate < today) {
      state = 'overdue';
    }

    return {
      loan,
      periodNumber: item.periodNumber,
      dueDate: item.dueDate,
      principalDue: item.principalDue,
      interestDue: item.interestDue,
      totalDue: item.totalDue,
      paidAmount: paidForRow,
      remainingAmount: rem,
      state,
    };
  });
}

export function buildTomorrowReminderMessage(
  customerName: string,
  companyName: string,
  installmentDue: number,
  dueDate: string,
  totalPaid: number,
  totalOwed: number,
  companyPhone: string,
): string {
  return `Habari ${customerName}, huu ni ukumbusho kutoka ${companyName}. Tarehe ya rejesho lako ni KESHO (${formatDateSW(dueDate)}). Kiasi cha rejesho la kesho ni ${formatTZS(installmentDue)}. Hadi sasa umeshalipa ${formatTZS(totalPaid)} na salio lote la mkopo ni ${formatTZS(totalOwed)}. Tafadhali lipa kwa wakati kuepuka adhabu ya ucheleweshaji. Simu: ${companyPhone}.`;
}

export function getTomorrowDueReminders(
  loans: Loan[],
  customers: Customer[],
  messageLogs: MessageLog[],
  todayStr: string = todayISO(),
): TomorrowReminderItem[] {
  const targetTomorrow = tomorrowISO(todayStr);
  const items: TomorrowReminderItem[] = [];

  for (const loan of loans) {
    if (loan.status === 'completed') continue;
    const customer = customers.find((c) => c.id === loan.customerId);
    if (!customer) continue;

    const installments = getLoanInstallmentsWithStatus(loan);
    const tomorrowInst = installments.find(
      (inst) => inst.dueDate === targetTomorrow && inst.remainingAmount > 0,
    );
    if (!tomorrowInst) continue;

    const totalPaid = getLoanPaidTotal(loan);
    const totalOwed = getLoanRemainingBalance(loan);
    const alreadyPushedToday = messageLogs.some(
      (m) => m.customerId === customer.id && m.sentDate === todayStr && m.channel === 'push',
    );
    const alreadyEmailedToday = messageLogs.some(
      (m) => m.customerId === customer.id && m.sentDate === todayStr && m.channel === 'email',
    );
    const loanMarker = `${loan.id}#${tomorrowInst.periodNumber}`;
    const alreadySmsedToday = messageLogs.some(
      (m) =>
        m.customerId === customer.id &&
        m.sentDate === todayStr &&
        m.channel === 'sms' &&
        (m.messageBody.includes(loanMarker) || !m.messageBody.includes('[AUTO-24H:')),
    );

    items.push({
      loan,
      customer,
      periodNumber: tomorrowInst.periodNumber,
      dueDate: tomorrowInst.dueDate,
      installmentRemaining: tomorrowInst.remainingAmount,
      totalPaid,
      totalOwed,
      alreadyPushedToday,
      alreadyEmailedToday,
      alreadySmsedToday,
      hasValidSmsPhone: isValidTzSmsPhone(customer.phone),
    });
  }

  return items.sort((a, b) => b.installmentRemaining - a.installmentRemaining);
}

export function buildDueTodayReminderMessage(
  customerName: string,
  companyName: string,
  installmentDue: number,
  dueDate: string,
  totalPaid: number,
  totalOwed: number,
  companyPhone: string,
): string {
  return `Habari ${customerName}, huu ni ukumbusho kutoka ${companyName}. Tarehe ya rejesho lako ni LEO (${formatDateSW(dueDate)}). Kiasi cha rejesho la leo ni ${formatTZS(installmentDue)}. Umeshalipa ${formatTZS(totalPaid)} na salio lote ni ${formatTZS(totalOwed)}. Tafadhali lipa leo kuepuka adhabu. Simu: ${companyPhone}.`;
}

export function buildOverdueReminderMessage(
  customerName: string,
  companyName: string,
  overdueAmount: number,
  dueDate: string,
  daysOverdue: number,
  totalPaid: number,
  totalOwed: number,
  companyPhone: string,
  penaltyPercent: number,
): string {
  return `TAARIFA MUHIMU ${customerName} (${companyName}): Rejesho la ${formatTZS(overdueAmount)} la tarehe ${formatDateSW(dueDate)} limechelewa siku ${daysOverdue}. Umeshalipa ${formatTZS(totalPaid)} na salio lote ni ${formatTZS(totalOwed)}. Tafadhali lipa haraka kuepuka adhabu ya ${penaltyPercent}%. Simu: ${companyPhone}.`;
}

function diffDaysISO(fromDateStr: string, toDateStr: string): number {
  const [fy, fm, fd] = fromDateStr.split('-').map(Number);
  const [ty, tm, td] = toDateStr.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 1;
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.max(1, Math.round((toMs - fromMs) / 86_400_000));
}

export function getRepaymentReminderBuckets(
  loans: Loan[],
  customers: Customer[],
  messageLogs: MessageLog[],
  todayStr: string = todayISO(),
): {
  dueToday: RepaymentReminderQueueItem[];
  dueTomorrow: RepaymentReminderQueueItem[];
  overdue: RepaymentReminderQueueItem[];
} {
  const targetTomorrow = tomorrowISO(todayStr);
  const dueToday: RepaymentReminderQueueItem[] = [];
  const dueTomorrow: RepaymentReminderQueueItem[] = [];
  const overdue: RepaymentReminderQueueItem[] = [];

  for (const loan of loans) {
    if (loan.status === 'completed') continue;
    const totalOwed = getLoanRemainingBalance(loan);
    if (totalOwed <= 0) continue;
    const customer = customers.find((c) => c.id === loan.customerId);
    if (!customer) continue;

    const totalPaid = getLoanPaidTotal(loan);
    const normalizedTzPhone = normalizeTzSmsPhone(customer.phone);
    const hasValidSmsPhone = Boolean(normalizedTzPhone);
    const installments = getLoanInstallmentsWithStatus(loan);

    const hasSmsedTodayForMarker = (marker: string) =>
      messageLogs.some(
        (m) =>
          m.customerId === customer.id &&
          m.sentDate === todayStr &&
          m.channel === 'sms' &&
          (m.messageBody.includes(marker) || !m.messageBody.includes('[AUTO-24H:')),
      );

    const todayInst = installments.find(
      (inst) => inst.dueDate === todayStr && inst.remainingAmount > 0,
    );
    if (todayInst) {
      dueToday.push({
        loan,
        customer,
        category: 'today',
        periodNumber: todayInst.periodNumber,
        dueDate: todayInst.dueDate,
        daysOverdue: 0,
        installmentRemaining: todayInst.remainingAmount,
        totalPaid,
        totalOwed,
        alreadySmsedToday: hasSmsedTodayForMarker(`${loan.id}#${todayInst.periodNumber}`),
        hasValidSmsPhone,
        normalizedTzPhone,
      });
    }

    const tomorrowInst = installments.find(
      (inst) => inst.dueDate === targetTomorrow && inst.remainingAmount > 0,
    );
    if (tomorrowInst) {
      dueTomorrow.push({
        loan,
        customer,
        category: 'tomorrow',
        periodNumber: tomorrowInst.periodNumber,
        dueDate: tomorrowInst.dueDate,
        daysOverdue: 0,
        installmentRemaining: tomorrowInst.remainingAmount,
        totalPaid,
        totalOwed,
        alreadySmsedToday: hasSmsedTodayForMarker(`${loan.id}#${tomorrowInst.periodNumber}`),
        hasValidSmsPhone,
        normalizedTzPhone,
      });
    }

    const overdueInsts = installments.filter(
      (inst) => inst.dueDate < todayStr && inst.remainingAmount > 0,
    );
    if (overdueInsts.length > 0 || (Boolean(loan.endDate) && loan.endDate < todayStr)) {
      const firstOverdue = overdueInsts[0];
      const refDueDate = firstOverdue?.dueDate || loan.endDate || todayStr;
      const overdueSum =
        overdueInsts.length > 0
          ? overdueInsts.reduce((s, inst) => s + inst.remainingAmount, 0)
          : totalOwed;
      overdue.push({
        loan,
        customer,
        category: 'overdue',
        periodNumber: firstOverdue?.periodNumber || loan.durationCount || 1,
        dueDate: refDueDate,
        daysOverdue: diffDaysISO(refDueDate, todayStr),
        installmentRemaining: Math.min(totalOwed, overdueSum),
        totalPaid,
        totalOwed,
        alreadySmsedToday: hasSmsedTodayForMarker(`OVERDUE:${loan.id}`),
        hasValidSmsPhone,
        normalizedTzPhone,
      });
    }
  }

  return {
    dueToday: dueToday.sort((a, b) => b.installmentRemaining - a.installmentRemaining),
    dueTomorrow: dueTomorrow.sort((a, b) => b.installmentRemaining - a.installmentRemaining),
    overdue: overdue.sort((a, b) => b.daysOverdue - a.daysOverdue || b.totalOwed - a.totalOwed),
  };
}

export function splitRepaymentPortions(
  loan: Loan,
  paymentAmount: number,
): { principalPortion: number; interestPortion: number; penaltyPortion: number } {
  const remPenalty = Math.max(0, (loan.penaltyApplied || 0) - (loan.totalPaidPenalty || 0));
  const remInterest = Math.max(0, (loan.totalInterest || 0) - (loan.totalPaidInterest || 0));
  const remPrincipal = Math.max(0, (loan.principal || 0) - (loan.totalPaidPrincipal || 0));

  let left = Math.max(0, Math.round(paymentAmount));

  // First clear any penalty, then proportional split between remaining interest & principal
  const penaltyPortion = Math.min(left, remPenalty);
  left -= penaltyPortion;

  const remPI = remInterest + remPrincipal;
  if (left <= 0 || remPI <= 0) {
    return { principalPortion: 0, interestPortion: 0, penaltyPortion };
  }

  if (left >= remPI) {
    return {
      principalPortion: remPrincipal,
      interestPortion: remInterest,
      penaltyPortion,
    };
  }

  const interestRatio = remInterest / remPI;
  let interestPortion = Math.round(left * interestRatio);
  interestPortion = Math.min(interestPortion, remInterest);
  let principalPortion = left - interestPortion;
  if (principalPortion > remPrincipal) {
    principalPortion = remPrincipal;
    interestPortion = Math.min(remInterest, left - principalPortion);
  }

  return { principalPortion, interestPortion, penaltyPortion };
}

export function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'cash':
      return 'Cash (Fedha Taslimu)';
    case 'bank':
      return 'Benki (Bank Transfer)';
    case 'mobile_money':
      return 'Mitandao ya Simu (Mobile Money)';
  }
}

export function getInterestTypeLabel(type: InterestType): string {
  switch (type) {
    case 'flat':
      return 'Riba Isiyobadilika (Flat Rate %)';
    case 'reducing':
      return 'Riba ya Kupungua (Reducing Balance %)';
    case 'fixed_amount':
      return 'Kiasi Maalum cha Riba (Tsh)';
  }
}

export function getFrequencyLabel(freq: RepaymentFrequency): string {
  return freq === 'weekly' ? 'Kila Wiki' : 'Kila Mwezi';
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildOfficeStampSvg(
  dateStr: string,
  dateLabel = 'TAREHE YA MKOPO',
  size = 172,
  idPrefix = 'html-stamp',
): string {
  const safeTopId = `${idPrefix}-top`;
  const safeBotId = `${idPrefix}-bot`;
  const safeDate = escapeHtml(formatDateSW(dateStr).toUpperCase());
  const safeLabel = escapeHtml(dateLabel);
  return `<svg width="${size}" height="${size}" viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" style="font-family: Arial, sans-serif;">
        <defs>
          <path id="${safeTopId}" d="M 31.74,111.20 A 62,62 0 1,1 148.26,111.20" />
          <path id="${safeBotId}" d="M 30.20,117.90 A 66,66 0 0,0 149.80,117.90" />
        </defs>
        <circle cx="90" cy="90" r="82" fill="rgba(30, 58, 138, 0.04)" stroke="#1e3a8a" stroke-width="3.5" />
        <circle cx="90" cy="90" r="76" fill="none" stroke="#1e3a8a" stroke-width="1.2" />
        <circle cx="90" cy="90" r="48" fill="none" stroke="#1e3a8a" stroke-width="1.4" />
        <text fill="#1e3a8a" font-size="10" font-weight="800" letter-spacing="1">
          <textPath href="#${safeTopId}" startOffset="50%" text-anchor="middle">MM MICROFINANCE-TANDAHIMBA</textPath>
        </text>
        <text fill="#1e3a8a" font-size="8.2" font-weight="700" letter-spacing="1">
          <textPath href="#${safeBotId}" startOffset="50%" text-anchor="middle">★ MHURI RASMI WA OFISI ★</textPath>
        </text>
        <text x="90" y="62" text-anchor="middle" fill="#1e3a8a" font-size="6.5" font-weight="700" letter-spacing="0.8">OFISI YA MIKOPO</text>
        <line x1="44" y1="69" x2="136" y2="69" stroke="#1e3a8a" stroke-width="1.2" />
        <text x="90" y="81" text-anchor="middle" fill="#1e3a8a" font-size="6.5" font-weight="700" letter-spacing="0.6">${safeLabel}</text>
        <text x="90" y="99" text-anchor="middle" fill="#1e3a8a" font-size="12.5" font-weight="800" letter-spacing="0.8">${safeDate}</text>
        <line x1="44" y1="109" x2="136" y2="109" stroke="#1e3a8a" stroke-width="1.2" />
        <text x="90" y="122" text-anchor="middle" fill="#1e3a8a" font-size="6.5" font-weight="700" letter-spacing="0.8">IMETHIBITISHWA</text>
      </svg>`;
}

function swahiliUnderThousand(n: number): string {
  const ones = [
    '',
    'Moja',
    'Mbili',
    'Tatu',
    'Nne',
    'Tano',
    'Sita',
    'Saba',
    'Nane',
    'Tisa',
  ];
  const tens = [
    '',
    'Kumi',
    'Ishirini',
    'Thelathini',
    'Arobaini',
    'Hamsini',
    'Sitini',
    'Sabini',
    'Themanini',
    'Tisini',
  ];
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (hundreds > 0) {
    parts.push(`Mia ${ones[hundreds]}`);
  }
  if (rem > 0) {
    if (rem < 10) {
      parts.push(ones[rem]);
    } else if (rem === 10) {
      parts.push('Kumi');
    } else if (rem < 20) {
      parts.push(`Kumi na ${ones[rem - 10]}`);
    } else {
      const t = Math.floor(rem / 10);
      const u = rem % 10;
      parts.push(u > 0 ? `${tens[t]} na ${ones[u]}` : tens[t]);
    }
  }
  return parts.join(' na ');
}

export function numberToSwahiliWords(amount: number): string {
  const n = Math.max(0, Math.round(Number(amount) || 0));
  if (n === 0) return 'Shilingi za Kitanzania Sifuri';

  const billions = Math.floor(n / 1_000_000_000);
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
  const laki = Math.floor((n % 1_000_000) / 100_000);
  const elfu = Math.floor((n % 100_000) / 1_000);
  const rest = n % 1_000;

  const segments: string[] = [];
  if (billions > 0) segments.push(`Bilioni ${swahiliUnderThousand(billions)}`);
  if (millions > 0) segments.push(`Milioni ${swahiliUnderThousand(millions)}`);
  if (laki > 0) segments.push(`Laki ${swahiliUnderThousand(laki)}`);
  if (elfu > 0) segments.push(`Elfu ${swahiliUnderThousand(elfu)}`);
  if (rest > 0) segments.push(swahiliUnderThousand(rest));

  const joined =
    segments.length <= 1
      ? segments[0]
      : `${segments.slice(0, -1).join(', ')} na ${segments[segments.length - 1]}`;

  return `Shilingi za Kitanzania ${joined} Tu`;
}

export function getContractNumber(loanId: string): string {
  const cleaned = (loanId || '').replace(/^loan_/i, '').replace(/[^a-zA-Z0-9_-]/g, '');
  return `MM2026/${cleaned || '001'}`;
}

export function getProcessingFeeText(principal: number): string {
  if (principal >= 200001) return 'TZS 2,000';
  if (principal >= 50000) return 'TZS 1,000';
  return 'TZS 1,000';
}

export interface ContractOptions {
  contractNo?: string;
  officeAddressText?: string;
  borrowerWorkLocation?: string;
  disbursementMethod?: string;
  loanPurpose?: string;
  processingFeeText?: string;
  otherFeesText?: string;
  installmentPeriodLabel?: string;
  gracePeriodDays?: number;
  penaltyRatePercent?: number;
  penaltyPeriodUnit?: string;
  defaultDaysThreshold?: number;
  collateralValueText?: string;
  witnessIdNumber?: string;
  lenderRoleTitle?: string;
  includeScheduleAttachment?: boolean;
}

export function formatOfficeContractAddress(company: CompanySettings): string {
  const rawReg = (company.region || '').trim();
  const dist = (company.district || 'TANDAHIMBA').trim().toUpperCase();
  if (!rawReg || rawReg.toUpperCase() === 'MTAA WA AMANI-MTWARA' || rawReg.toUpperCase() === 'KATA/AMANI') {
    return `Kata/AMANI, ${dist}, MTWARA`;
  }
  const regUpper = rawReg.toUpperCase();
  if (regUpper.includes('MTWARA')) {
    return `${rawReg}, ${dist}`;
  }
  return `${rawReg}, ${dist}, MTWARA`;
}

export function buildSwahiliContractHtml(
  loan: Loan,
  customer: Customer,
  company: CompanySettings,
  options?: ContractOptions,
): string {
  const isTemplate = loan.id === 'loan_2026_MFANO';
  const freqPeriodUnit = loan.frequency === 'weekly' ? 'wiki' : 'mwezi';
  const freqScheduleLabel =
    options?.installmentPeriodLabel?.trim() ||
    (isTemplate
      ? 'kila siku / kila wiki / kila mwezi'
      : loan.frequency === 'weekly'
        ? 'kila wiki'
        : 'kila mwezi');
  const durationUnitCaps = isTemplate
    ? 'WIKI / MWEZI'
    : `${loan.durationCount} ${loan.frequency === 'weekly' ? 'WIKI' : 'MIEZI'}`;
  const collateralText = escapeHtml(
    loan.collateral || customer.collateral || 'Vifaa vilivyoorodheshwa kwenye fomu ya dhamana, au hati',
  );
  const collateralValRaw = (options?.collateralValueText || '').trim();
  const safeCollateralVal = escapeHtml(collateralValRaw || '..............................');
  const graceDays = Math.max(0, Math.round(options?.gracePeriodDays ?? 3));
  const defaultDays = Math.max(1, Math.round(options?.defaultDaysThreshold ?? 60));
  const penaltyRate =
    options?.penaltyRatePercent !== undefined
      ? options.penaltyRatePercent
      : (loan.penaltyPercent || 8);
  const penaltyPeriodUnit =
    options?.penaltyPeriodUnit?.trim() || (isTemplate ? 'siku / wiki / mwezi' : freqPeriodUnit);
  const interestPctDisplay =
    loan.interestType === 'fixed_amount'
      ? `${Math.round((loan.totalInterest / Math.max(1, loan.principal)) * 100)}%`
      : `${loan.interestValue}%`;
  const interestMethodLabel = isTemplate
    ? 'Salio LISILOPUNGUA / Riba Maalum'
    : loan.interestType === 'reducing'
      ? 'Salio LINALOPUNGUA (Reducing Balance)'
      : loan.interestType === 'fixed_amount'
        ? 'Riba Maalum (Fixed Amount)'
        : 'Salio LISILOPUNGUA / Riba Maalum';
  const disbursementMethod =
    options?.disbursementMethod?.trim() ||
    (customer.bankName && customer.bankAccountNumber
      ? `Akaunti ya Benki (${customer.bankName} - ${customer.bankAccountNumber}) / Huduma ya Malipo ya Simu / Njia Rasmi`
      : `Akaunti ya Benki / Huduma ya Malipo ya Simu / Njia Rasmi (${company.paymentChannelsNote || 'M-Pesa / Tigo Pesa / Benki'})`);
  const loanPurpose =
    options?.loanPurpose?.trim() ||
    loan.notes?.trim() ||
    customer.occupation?.trim() ||
    'mtaji wa biashara / mahitaji binafsi';

  const safeOfficeAddress = escapeHtml(
    options?.officeAddressText?.trim() || formatOfficeContractAddress(company),
  );
  const safeCompanyName = escapeHtml(company.companyName || 'MM MICROFINANCE');
  const safeCompanyPhone = escapeHtml(company.phone || '0627583847');
  const safeCompanyEmail = escapeHtml(company.email || OFFICIAL_COMPANY_EMAIL);
  const lenderRole = (options?.lenderRoleTitle || 'Afisa Mkopeshaji').trim();
  const safeLenderNameAndRole = escapeHtml(
    lenderRole ? `${company.lenderName} (${lenderRole})` : company.lenderName,
  );
  const safeLenderWitness = escapeHtml(company.lenderWitnessName);
  const safeCustomerName = escapeHtml(customer.fullName);
  const safeCustomerPhone = escapeHtml(customer.phone);
  const safeCustomerStreet = escapeHtml(customer.street || '....................');
  const safeCustomerDistrict = escapeHtml(customer.district || '....................');
  const safeCustomerOccupation = escapeHtml(customer.occupation || 'Biashara / Kazi');
  const safeWorkLocation = escapeHtml(
    options?.borrowerWorkLocation?.trim() ||
      `${customer.street || '....................'}, ${customer.district || '....................'}`,
  );
  const safeCustomerId = escapeHtml(customer.idNumber || '........................................');
  const safeWitnessName = escapeHtml(customer.witnessName);
  const safeWitnessPhone = escapeHtml(customer.witnessPhone);
  const safeWitnessId = escapeHtml((options?.witnessIdNumber || '').trim() || '........................');
  const safeWitnessAddress = escapeHtml(
    `${customer.witnessStreet || customer.street || '-'}, ${customer.witnessDistrict || customer.district || '-'}`,
  );
  const safeContractNo = escapeHtml(
    options?.contractNo?.trim() || (isTemplate ? 'MM2026/' : getContractNumber(loan.id)),
  );
  const safeStartDate = escapeHtml(isTemplate ? '[Tarehe]' : formatDateSW(loan.startDate));
  const safeEndDate = escapeHtml(isTemplate ? '[Tarehe ya Mwisho]' : formatDateSW(loan.endDate));
  const safePrincipalNum = escapeHtml(
    isTemplate ? '..............................' : loan.principal.toLocaleString('en-US'),
  );
  const safePrincipalWords = escapeHtml(
    isTemplate
      ? '....................................................................................'
      : numberToSwahiliWords(loan.principal),
  );
  const safeTotalDueNum = escapeHtml(
    isTemplate ? '.....................' : loan.totalDue.toLocaleString('en-US'),
  );
  const installmentAmount = Math.round(
    (loan.principal + loan.totalInterest) / Math.max(1, loan.durationCount),
  );
  const safeInstallmentNum = escapeHtml(
    isTemplate ? '................................' : installmentAmount.toLocaleString('en-US'),
  );
  const safePaymentChannels = escapeHtml(
    company.paymentChannelsNote || 'Akaunti ya Benki / Lipa Namba / Namba ya Malipo ya Kampuni',
  );
  const safeDisbursementMethod = escapeHtml(disbursementMethod);
  const safeLoanPurpose = escapeHtml(loanPurpose);
  const safeProcessingFee = escapeHtml(
    options?.processingFeeText?.trim() || getProcessingFeeText(loan.principal),
  );
  const safeOtherFees = escapeHtml(options?.otherFeesText?.trim() || 'HAKUNA');

  const includeSchedule = options?.includeScheduleAttachment !== false && !isTemplate;
  const calcSchedule = includeSchedule
    ? calculateLoan(
        loan.principal,
        loan.interestType,
        loan.interestValue,
        loan.frequency,
        loan.durationCount,
        loan.startDate,
      ).schedule
    : [];

  const scheduleSectionHtml =
    includeSchedule && calcSchedule.length > 0
      ? `
  <div class="schedule-section">
    <h4 class="clause-title">KIAMBATISHO: TAARIFA YA UFUPISHO WA MASHARTI (KEY FACTS) &amp; JEDWALI LA MAREJESHO</h4>
    <table class="meta-table">
      <tr>
        <td class="label">Mtaji wa Mkopo (Principal):</td>
        <td><strong>TZS ${safePrincipalNum}</strong></td>
        <td class="label">Riba Jumla:</td>
        <td><strong>TZS ${escapeHtml(loan.totalInterest.toLocaleString('en-US'))} (${escapeHtml(interestPctDisplay)})</strong></td>
      </tr>
      <tr>
        <td class="label">Jumla Kuu ya Kurejesha:</td>
        <td><strong>TZS ${safeTotalDueNum}</strong></td>
        <td class="label">Ada ya Uchakataji:</td>
        <td><strong>${safeProcessingFee}</strong></td>
      </tr>
    </table>
    <table class="meta-table">
      <thead>
        <tr>
          <td class="label">Awamu</td>
          <td class="label">Tarehe ya Rejesho</td>
          <td class="label">Mtaji (TZS)</td>
          <td class="label">Riba (TZS)</td>
          <td class="label">Jumla ya Rejesho (TZS)</td>
        </tr>
      </thead>
      <tbody>
        ${calcSchedule
          .map(
            (row) => `
        <tr>
          <td>#${row.periodNumber}</td>
          <td>${escapeHtml(formatDateSW(row.dueDate))}</td>
          <td>${escapeHtml(row.principalDue.toLocaleString('en-US'))}</td>
          <td>${escapeHtml(row.interestDue.toLocaleString('en-US'))}</td>
          <td><strong>${escapeHtml(row.totalDue.toLocaleString('en-US'))}</strong></td>
        </tr>`,
          )
          .join('')}
      </tbody>
    </table>
  </div>`
      : '';

  const safeLogoSrc = getEffectiveExportLogoSrc(company.logoDataUrl);
  const logoHeaderHtml = `<img src="${safeLogoSrc}" alt="Logo ya ${safeCompanyName}" style="height:48px;width:48px;object-fit:contain;border-radius:50%;background:#ffffff;padding:2px;border:1px solid #e2e8f0;" />`;

  return `<!doctype html>
<html lang="sw">
<head>
<meta charset="UTF-8" />
<title>Mkataba wa Mkopo - ${safeCustomerName}</title>
<style>
  body { font-family: "Public Sans", Arial, Helvetica, sans-serif; color: #1e293b; max-width: 820px; margin: 24px auto; padding: 28px 34px; line-height: 1.6; font-size: 13.5px; }
  .running-header { display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 11px; color: #64748b; padding-bottom: 10px; border-bottom: 1px solid #cbd5e1; margin-bottom: 16px; }
  .meta-table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 12.5px; }
  .meta-table td { border: 1px solid #cbd5e1; padding: 7px 10px; vertical-align: top; }
  .meta-table td.label { font-weight: 700; color: #0f172a; background: #f8fafc; }
  h4.clause-title { font-size: 13.5px; font-weight: 700; color: #1e3a8a; text-transform: uppercase; border-bottom: 1.5px solid #334155; padding-bottom: 3px; margin: 18px 0 10px; page-break-after: avoid; }
  p { margin: 8px 0; text-align: justify; }
  ul.clause-list { margin: 6px 0 10px; padding-left: 22px; }
  ul.clause-list li { margin: 5px 0; text-align: justify; }
  .fill { font-weight: 700; color: #0f172a; }
  .sig-table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 12.5px; page-break-inside: avoid; }
  .sig-table td { width: 50%; border: 1px solid #cbd5e1; padding: 10px 12px; vertical-align: top; line-height: 1.75; }
  .sig-heading { font-weight: 700; color: #0f172a; margin-bottom: 4px; text-transform: uppercase; }
  .schedule-section { margin-top: 24px; page-break-before: auto; }
  .stamp-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-top: 22px; padding-top: 14px; border-top: 1px solid #cbd5e1; -webkit-print-color-adjust: exact; print-color-adjust: exact; page-break-inside: avoid; }
  .stamp-meta { font-size: 11.5px; color: #475569; line-height: 1.6; }
  .stamp-box { transform: rotate(-6deg); flex-shrink: 0; }
  .legal-footer { text-align: center; font-size: 11px; color: #64748b; margin-top: 24px; padding-top: 10px; border-top: 1px solid #e2e8f0; }
  .action-bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 14px; margin-bottom: 18px; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 8px; }
  .btn { padding: 7px 14px; border-radius: 6px; font-size: 12px; font-weight: 600; cursor: pointer; border: 1px solid #cbd5e1; background: #ffffff; color: #0f172a; }
  .btn-primary { background: #0f172a; color: #ffffff; border-color: #0f172a; }
  @media print { .no-print { display: none !important; } body { margin: 0; padding: 16px; } }
</style>
</head>
<body>
  <div class="action-bar no-print">
    <button type="button" class="btn" onclick="window.close(); if (!window.closed && window.history.length > 1) window.history.back();">← Ondoka / Funga</button>
    <button type="button" class="btn btn-primary" onclick="window.print()">Chapisha Mkataba / Hifadhi PDF</button>
  </div>

  <div class="running-header">
    <div>${logoHeaderHtml}</div>
    <div>[${safeCompanyName}] &nbsp;|&nbsp; Mkataba wa Mkopo (Loan Agreement)</div>
  </div>

  <table class="meta-table">
    <tr>
      <td class="label" style="width:32%;">Namba ya Mkataba:</td>
      <td><span class="fill">${safeContractNo}</span></td>
    </tr>
    <tr>
      <td class="label">Tarehe ya Mkataba:</td>
      <td><span class="fill">${safeStartDate}</span></td>
    </tr>
    <tr>
      <td class="label">Mkopesha:</td>
      <td><span class="fill">${safeCompanyName}</span></td>
    </tr>
    <tr>
      <td class="label">Mkopaji:</td>
      <td><span class="fill">${safeCustomerName}</span></td>
    </tr>
  </table>

  <p>Mkataba huu umefungwa leo tarehe <span class="fill">${safeStartDate}</span> baina ya:</p>
  <ul class="clause-list">
    <li>
      <strong>1. MKOPESHAJI:</strong> <span class="fill">${safeCompanyName} / MKOPESHAJI</span> (ambaye katika mkataba huu atajulikana kama "Mkopesha"), mwenye anwani ya ofisi <span class="fill">${safeOfficeAddress}</span> na namba ya simu <span class="fill">${safeCompanyPhone}</span>.
    </li>
    <li>
      <strong>2. MKOPAJI:</strong> <span class="fill">${safeCustomerName}</span> (ambaye katika mkataba huu atajulikana kama "Mkopaji"), mwenye kitambulisho cha NIDA <span class="fill">${safeCustomerId}</span>, anayeishi MTAA WA <span class="fill">${safeCustomerStreet}</span>, WILAYA YA <span class="fill">${safeCustomerDistrict}</span>, anayefanya shughuli ya <span class="fill">${safeCustomerOccupation}</span> katika Eneo la <span class="fill">${safeWorkLocation}</span> na namba ya simu <span class="fill">${safeCustomerPhone}</span>.
    </li>
  </ul>

  <h4 class="clause-title">KIFUNGU CHA 1: KIASI CHA MKOPO NA UTOAJI WA FEDHA</h4>
  <p><strong>1.1</strong> Mkopesha anakubali kumpatia Mkopaji mkopo wa kiasi cha TZS <span class="fill">${safePrincipalNum}</span> (<span class="fill">${safePrincipalWords}</span>), kwa mujibu wa masharti yaliyoainishwa katika mkataba huu.</p>
  <p><strong>1.2</strong> Kiasi hicho kitatolewa kupitia <span class="fill">${safeDisbursementMethod}</span> yenye jina la Mkopaji baada ya Mkopaji kukamilisha taratibu zote za maombi, udhamini, na dhamana.</p>
  <p><strong>1.3</strong> Mkopaji anakiri kuwa fedha hizi zitatumika kwa ajili ya <span class="fill">${safeLoanPurpose}</span> pekee, na hatatumia mkopo huu kwa shughuli yoyote iliyo kinyume cha sheria.</p>

  <h4 class="clause-title">KIFUNGU CHA 2: RIBA, TOZO NA JUMLA YA MAREJESHO</h4>
  <p><strong>2.1</strong> Mkopo utatozwa riba ya <span class="fill">${escapeHtml(interestPctDisplay)}</span> kwa <span class="fill">${freqPeriodUnit} / kipindi</span> kwa mfumo wa <span class="fill">${escapeHtml(interestMethodLabel)}</span>.</p>
  <p><strong>2.2</strong> Ada nyinginezo zilizo wazi kabla ya kusaini mkataba ni:</p>
  <ul class="clause-list">
    <li><strong>Ada ya uchakataji/maombi:</strong> TZS 1,000 KWA MKOPO UNAOANZIA TSH 50,000 HADI 200,000/- NA TZS 2,000/- KWA KIWANGO CHA 200,000 HADI 1,000,000/- (Ada husika: <span class="fill">${safeProcessingFee}</span>).</li>
    <li><strong>Tozo nyingine (kama zipo):</strong> <span class="fill">${safeOtherFees}</span></li>
  </ul>
  <p><strong>2.3</strong> Jumla kuu ya mkopo pamoja na riba itakuwa TZS <span class="fill">${safeTotalDueNum}</span> (au kulingana na Jedwali la Marejesho / Repayment Schedule litakalotolewa kwa Mkopaji kama kiambatisho cha mkataba huu).</p>
  <p><strong>2.4</strong> Mkopaji anakiri kupewa na kuelewa Taarifa ya Ufupisho wa Masharti (Key Facts Statement) na Jedwali la Marejesho kabla ya kusaini mkataba huu.</p>

  <h4 class="clause-title">KIFUNGU CHA 3: RATIBA NA NJIA YA MAREJESHO</h4>
  <p><strong>3.1</strong> Mkopaji atarejesha mkopo huu ndani ya muda wa <span class="fill">${escapeHtml(durationUnitCaps)}</span> kuanzia tarehe <span class="fill">${safeStartDate}</span> hadi tarehe <span class="fill">${safeEndDate}</span>.</p>
  <p><strong>3.2</strong> Kila rejesho litakuwa la kiasi cha TZS <span class="fill">${safeInstallmentNum}</span> kwa <span class="fill">${escapeHtml(freqScheduleLabel)}</span>.</p>
  <p><strong>3.3</strong> Malipo yote yatafanyika kupitia njia rasmi zilizoidhinishwa na Mkopesha (<span class="fill">${safePaymentChannels}</span>). Mkopaji atahakikisha anapata uthibitisho/risiti ya malipo kwa kila rejesho. Malipo yoyote yaliyofanywa nje ya njia rasmi yatahesabiwa kuwa hayajafika kwa Mkopesha mpaka yathibitishwe rasmi.</p>

  <h4 class="clause-title">KIFUNGU CHA 4: UCHELEWESHAJI WA MALIPO NA ADHABU</h4>
  <p><strong>4.1</strong> Endapo Mkopaji atashindwa kulipa rejesho kwa wakati ndani ya muda wa neema wa siku <span class="fill">${graceDays}</span> (ikiwa upo), kiasi kilichocheleweshwa kitatozwa adhabu ya <span class="fill">${penaltyRate}%</span> kwa <span class="fill">${escapeHtml(penaltyPeriodUnit)}</span>.</p>
  <p><strong>4.2</strong> Endapo Mkopaji atakabiliwa na changamoto ya kifedha inayoweza kuathiri ulipaji, atawajibika kutoa taarifa kwa maandishi au kwa njia rasmi ya mawasiliano kwa Mkopesha kabla ya tarehe ya rejesho ili kujadili utaratibu unaokubalika kisheria.</p>

  <h4 class="clause-title">KIFUNGU CHA 5: DHAMANA NA UDHAMINI</h4>
  <p><strong>5.1</strong> Ili kuhakikisha ulipaji wa mkopo huu, Mkopaji ameweka dhamana ifuatayo: <span class="fill">${collateralText}</span> yenye makadirio ya thamani ya TZS <span class="fill">${safeCollateralVal}</span>.</p>
  <p><strong>5.2</strong> Mkopaji anathibitisha kuwa dhamana hiyo ni mali yake halali, haina mgogoro, haijawekwa rehani mahali pengine, na haitauzwa, kuhamishwa, au kuharibiwa kwa namna yoyote bila ridhaa ya maandishi ya Mkopesha wakati mkopo ungali hai.</p>
  <p><strong>5.3 Mdhamini:</strong> Mkataba huu pia umeambatana na Tamko la Mdhamini la <span class="fill">${safeWitnessName}</span>, mwenye kitambulisho <span class="fill">${safeWitnessId}</span>, anayeishi <span class="fill">${safeWitnessAddress}</span>, simu <span class="fill">${safeWitnessPhone}</span>, ambaye anakubali kwa hiari yake kusimamia/kuwajibika kwa mujibu wa masharti ya udhamini yaliyoainishwa kwenye fomu ya udhamini.</p>

  <h4 class="clause-title">KIFUNGU CHA 6: UVUNJAJI WA MKATABA NA UTEKELEZAJI WA HAKI</h4>
  <p><strong>6.1</strong> Mkataba huu utachukuliwa kuwa umevunjwa endapo:</p>
  <ul class="clause-list">
    <li>Mkopaji atashindwa kulipa marejesho kwa muda wa siku <span class="fill">${defaultDays}</span> mfululizo bila makubaliano rasmi.</li>
    <li>Mkopaji atatoa taarifa au nyaraka za uongo wakati wa kuomba mkopo.</li>
    <li>Mkopaji atakiuka masharti ya dhamana au atatoroka eneo la uendeshaji bila taarifa.</li>
  </ul>
  <p><strong>6.2</strong> Baada ya kutoa notisi stahiki ya madai (Demand Notice), Mkopesha atakuwa na haki ya kuchukua hatua za kisheria zikiwemo:</p>
  <ul class="clause-list">
    <li>Kuripoti taarifa za ucheleweshaji/malipo kwenye kanzidata ya mikopo (Credit Reference Bureau - CRB) kwa mujibu wa sheria.</li>
    <li>Kutwaa na kuuza dhamana kwa kufuata taratibu za kisheria ili kufidia salio la mkopo, riba halali, na gharama stahiki za utekelezaji. Ikitokea fedha zilizopatikana baada ya mauzo na gharama zilizidi deni, ziada itarejeshwa kwa Mkopaji; na ikipungua, Mkopaji atabaki na wajibu wa kulipa salio lililosalia.</li>
  </ul>

  <h4 class="clause-title">KIFUNGU CHA 7: ULINZI WA TAARIFA, HAKI ZA MTEJA NA UTATUZI WA MIGOGORO</h4>
  <p><strong>7.1</strong> Pande zote zitaheshimu kanuni za usiri wa taarifa za binafsi na ulinzi wa walaji wa huduma za fedha. Mkopaji ana haki ya kupata taarifa sahihi ya salio lake na risiti za malipo wakati wowote.</p>
  <p><strong>7.2</strong> Mkopaji ana haki ya kuwasilisha malalamiko yoyote kuhusu huduma au mahesabu ya mkopo kupitia <span class="fill">Simu ya Huduma kwa Wateja: ${safeCompanyPhone}, Barua pepe: ${safeCompanyEmail}, au Ofisi ya ${safeCompanyName} (${safeOfficeAddress})</span>, na Mkopesha atayashughulikia kwa haki na kwa mujibu wa taratibu.</p>
  <p><strong>7.3</strong> Mgogoro wowote utakaotokea kutokana na mkataba huu utatafutiwa suluhu kwanza kwa njia ya majadiliano ya kirafiki; ukishindikana, utapelekwa mbele ya mahakama au chombo chenye mamlaka ya kisheria nchini Tanzania.</p>

  <h4 class="clause-title">KIFUNGU CHA 8: KUKIRI NA KUSAINI MKATABA</h4>
  <p>Mimi <span class="fill">${safeCustomerName}</span>, ninathibitisha kuwa nimesoma / nimesomewa na kuelewa kikamilifu vipengele vyote vya mkataba huu kabla ya kuutia saini, na ninakubali kufungwa na masharti yake.</p>

  <table class="sig-table">
    <tr>
      <td>
        <div class="sig-heading">MKOPAJI:</div>
        <div>Jina: <strong>${safeCustomerName}</strong></div>
        <div>Sahihi: _________________________</div>
        <div>Tarehe: __________________</div>
      </td>
      <td>
        <div class="sig-heading">KWA NIABA YA MKOPESHA (${safeCompanyName}):</div>
        <div>Jina &amp; Cheo: <strong>${safeLenderNameAndRole}</strong></div>
        <div>Sahihi: _________________________</div>
        <div>Tarehe: _________________________</div>
      </td>
    </tr>
    <tr>
      <td>
        <div class="sig-heading">SHAHIDI WA MKOPAJI:</div>
        <div>Jina: <strong>${safeWitnessName}</strong></div>
        <div>Simu: <strong>${safeWitnessPhone}</strong></div>
        <div>Sahihi: _________________________</div>
      </td>
      <td>
        <div class="sig-heading">SHAHIDI WA MKOPESHA:</div>
        <div>Jina: <strong>${safeLenderWitness}</strong></div>
        <div>Simu: <strong>${safeCompanyPhone}</strong></div>
        <div>Sahihi: _________________________</div>
      </td>
    </tr>
  </table>

  ${scheduleSectionHtml}

  <div class="stamp-row">
    <div class="stamp-meta">
      <div><strong>UTHIBITISHO WA OFISI (${safeCompanyName})</strong></div>
      <div>Namba ya Mkataba: <strong>${safeContractNo}</strong></div>
      <div>Tarehe ya Kuchukua Mkopo: <strong>${safeStartDate}</strong></div>
      <div>Tarehe ya Mwisho wa Mkopo: <strong>${safeEndDate}</strong></div>
    </div>
    <div class="stamp-box">
      ${buildOfficeStampSvg(loan.startDate, 'TAREHE YA MKOPO', 172, 'html-contract-stamp')}
    </div>
  </div>

  <div class="legal-footer">
    Nyaraka Rasmi ya Uendeshaji — Sheria ya Huduma Ndogo za Fedha, 2018 (Tanzania)
  </div>
</body>
</html>`;
}

export function buildReceiptHtml(
  repayment: Repayment,
  loan: Loan,
  customer: Customer,
  company: CompanySettings,
): string {
  const totalPaidNow = getLoanPaidTotal(loan);
  const penaltyRow =
    repayment.penaltyPortion > 0
      ? `<tr><td>Adhabu Iliyolipwa</td><td>${escapeHtml(formatTZS(repayment.penaltyPortion))}</td></tr>`
      : '';
  const locationText = [
    company.district || 'TANDAHIMBA',
    company.region || 'MTAA WA AMANI-MTWARA',
  ]
    .filter(Boolean)
    .join('-');
  const contactParts = [
    company.phone ? `Simu: ${company.phone}` : '',
    company.email ? `Email: ${company.email}` : '',
    OFFICIAL_DOMAIN,
  ].filter(Boolean);
  const safeReceiptNo = escapeHtml(repayment.receiptNumber);
  const safeCompanyName = escapeHtml(company.companyName);
  const safeContractOrg = escapeHtml(company.contractOrgName || company.companyName);
  const safeLocation = escapeHtml(locationText);
  const safeContact = escapeHtml(contactParts.join(' · '));
  const safeLender = escapeHtml(company.lenderName);
  const safePaymentDate = escapeHtml(formatDateSW(repayment.paymentDate));
  const safeCustomerName = escapeHtml(customer.fullName);
  const safeCustomerPhone = escapeHtml(customer.phone);
  const safeLoanType = escapeHtml(loan.loanTypeName);
  const safeChannelDetail = repayment.channelDetail ? ` (${escapeHtml(repayment.channelDetail)})` : '';
  const safeMethodLabel = escapeHtml(getPaymentMethodLabel(repayment.paymentMethod));
  const safeChannelsNote = company.paymentChannelsNote ? escapeHtml(company.paymentChannelsNote) : '';
  const safeLogoSrc = getEffectiveExportLogoSrc(company.logoDataUrl);
  const receiptLogoHtml = `<img src="${safeLogoSrc}" alt="Logo ya ${safeCompanyName}" style="display:block;margin:0 auto 8px;height:68px;width:68px;object-fit:contain;border-radius:50%;background:#ffffff;padding:2px;border:1px solid #e2e8f0;" />`;

  return `<!doctype html>
<html lang="sw">
<head>
<meta charset="UTF-8" />
<title>Risiti ${safeReceiptNo}</title>
<style>
  body { font-family: Arial, sans-serif; max-width: 480px; margin: 24px auto; padding: 20px; border: 1px solid #cbd5e1; color: #0f172a; }
  h1 { font-size: 18px; margin: 0; text-align: center; }
  .sub { font-size: 12px; color: #475569; text-align: center; margin-top: 4px; line-height: 1.45; }
  .company-box { border-bottom: 1px solid #cbd5e1; padding-bottom: 12px; margin-bottom: 12px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
  td { padding: 6px 0; border-bottom: 1px solid #e2e8f0; }
  td:last-child { text-align: right; font-weight: 600; }
  .total { font-size: 15px; border-top: 2px solid #0f172a; border-bottom: 2px solid #0f172a; }
  .channels { margin-top: 12px; padding: 8px 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; font-size: 11px; color: #334155; }
  .action-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 10px; margin-bottom: 14px; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 6px; }
  .btn { padding: 6px 12px; border-radius: 5px; font-size: 12px; font-weight: 600; cursor: pointer; border: 1px solid #cbd5e1; background: #ffffff; color: #0f172a; }
  .btn-primary { background: #0f172a; color: #ffffff; border-color: #0f172a; }
  .stamp-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 16px; padding-top: 12px; border-top: 1px solid #cbd5e1; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .stamp-meta { font-size: 11px; color: #334155; line-height: 1.55; }
  .stamp-box { transform: rotate(-6deg); flex-shrink: 0; }
  @media print { .no-print { display: none !important; } }
</style>
</head>
<body>
  <div class="action-bar no-print">
    <button type="button" class="btn" onclick="window.close(); if (!window.closed && window.history.length > 1) window.history.back();">← Ondoka / Funga</button>
    <button type="button" class="btn btn-primary" onclick="window.print()">Chapisha Risiti</button>
  </div>
  <div class="company-box">
    ${receiptLogoHtml}
    <h1>${safeCompanyName}</h1>
    <div class="sub">
      <div><strong>${safeContractOrg}</strong></div>
      <div>${safeLocation}</div>
      <div>${safeContact}</div>
      <div>Afisa Mkopeshaji: ${safeLender}</div>
    </div>
  </div>
  <h2 style="font-size:14px;text-align:center;text-transform:uppercase;margin:8px 0;">RISITI RASMI YA MALIPO YA MKOPO</h2>
  <table>
    <tr><td>Namba ya Risiti</td><td>${safeReceiptNo}</td></tr>
    <tr><td>Tarehe ya Malipo</td><td>${safePaymentDate}</td></tr>
    <tr><td>Jina la Mteja</td><td>${safeCustomerName}</td></tr>
    <tr><td>Simu ya Mteja</td><td>${safeCustomerPhone}</td></tr>
    <tr><td>Aina ya Mkopo</td><td>${safeLoanType}</td></tr>
    <tr><td>Njia ya Malipo</td><td>${safeMethodLabel}${safeChannelDetail}</td></tr>
    ${penaltyRow}
    <tr class="total"><td>KIASI ALICHOLIPA SASA</td><td>${escapeHtml(formatTZS(repayment.amount))}</td></tr>
    <tr><td>Jumla Aliyolipa Hadi Sasa</td><td>${escapeHtml(formatTZS(totalPaidNow))}</td></tr>
    <tr class="total"><td>SALIO ANACHODAIWA</td><td>${escapeHtml(formatTZS(repayment.balanceAfter))}</td></tr>
  </table>
  ${safeChannelsNote ? `<div class="channels"><strong>Njia Rasmi za Malipo:</strong> ${safeChannelsNote}</div>` : ''}
  <div class="stamp-row">
    <div class="stamp-meta">
      <div><strong>UTHIBITISHO WA OFISI</strong></div>
      <div>${safeCompanyName} · ${safeLocation}</div>
      <div>Risiti Na: <strong>${safeReceiptNo}</strong></div>
      <div>Tarehe: <strong>${safePaymentDate}</strong></div>
    </div>
    <div class="stamp-box">
      ${buildOfficeStampSvg(repayment.paymentDate, 'TAREHE YA MALIPO', 136, 'html-receipt-stamp')}
    </div>
  </div>
  <p style="font-size:11px;text-align:center;color:#64748b;margin-top:12px;">Asante kwa kufanya rejesho kwa wakati. ${safeCompanyName} (${escapeHtml(OFFICIAL_DOMAIN)})</p>
</body>
</html>`;
}

export function buildReceiptShareText(
  repayment: Repayment,
  loan: Loan,
  customer: Customer,
  company: CompanySettings,
): string {
  const totalPaidNow = getLoanPaidTotal(loan);
  const locationText = [
    company.district || 'TANDAHIMBA',
    company.region || 'MTAA WA AMANI-MTWARA',
  ]
    .filter(Boolean)
    .join('-');

  const lines = [
    `*RISITI RASMI YA REJESHO LA MKOPO*`,
    `--------------------------------`,
    `*${company.companyName}*`,
    company.contractOrgName && company.contractOrgName !== company.companyName
      ? `Taasisi: ${company.contractOrgName}`
      : '',
    locationText ? `Anwani: ${locationText}` : '',
    `Simu ya Ofisi: ${company.phone}`,
    company.email ? `Email: ${company.email}` : '',
    `Afisa Mkopeshaji: ${company.lenderName}`,
    `Tovuti: https://${OFFICIAL_DOMAIN}`,
    `--------------------------------`,
    `Namba ya Risiti: ${repayment.receiptNumber}`,
    `Tarehe ya Malipo: ${formatDateSW(repayment.paymentDate)}`,
    `Mteja: ${customer.fullName}`,
    `Simu ya Mteja: ${customer.phone}`,
    `Aina ya Mkopo: ${loan.loanTypeName}`,
    `Njia ya Malipo: ${getPaymentMethodLabel(repayment.paymentMethod)}${repayment.channelDetail ? ` (${repayment.channelDetail})` : ''}`,
    repayment.penaltyPortion > 0 ? `Adhabu Iliyolipwa: ${formatTZS(repayment.penaltyPortion)}` : '',
    `*Kiasi Alicholipa Sasa: ${formatTZS(repayment.amount)}*`,
    `Jumla Aliyolipa Hadi Sasa: ${formatTZS(totalPaidNow)}`,
    `*Salio Anachodaiwa: ${formatTZS(repayment.balanceAfter)}*`,
    company.paymentChannelsNote ? `--------------------------------\nMalipo Rasmi: ${company.paymentChannelsNote}` : '',
    `--------------------------------`,
    `Asante kwa kufanya rejesho kwa wakati. Imetolewa na ${company.companyName}.`,
  ];

  return lines.filter(Boolean).join('\n');
}

export const OFFICIAL_DOMAIN = 'www.mm-microfinance.co.tz';
export const OFFICIAL_ORIGIN = 'https://www.mm-microfinance.co.tz';
export const OFFICIAL_COMPANY_EMAIL = 'mm-microfinance2026@gmail.com';

export function getOfficialApplyUrl(): string {
  return `${OFFICIAL_ORIGIN}/?omba=1`;
}

export const LOAN_PROGRESS_STAGES = [
  'Ombi limepokelewa na linaanza kushughulikiwa',
  'Uhakiki wa taarifa binafsi na kitambulisho unaendelea',
  'Uthibitisho wa mdhamini na dhamana unaendelea',
  'Maandalizi ya mkataba wa mkopo yanaendelea',
  'Mkopo upo hatua ya mwisho ya kuidhinishwa',
  'Mkopo umekamilika na uko tayari kutolewa (malipo)',
] as const;

export function buildLoanProcessingMessage(
  customerName: string,
  companyName: string,
  stageText: string,
  officePhone: string,
  loanAmount?: number,
  companyEmail?: string,
): string {
  const amountText =
    loanAmount && loanAmount > 0 ? ` wa kiasi cha ${formatTZS(loanAmount)}` : '';
  const contactEmail = (companyEmail || '').trim() || OFFICIAL_COMPANY_EMAIL;
  return `Habari ${customerName}, tunakujulisha kutoka ${companyName} kuwa ombi/mkopo wako${amountText} UNASHUGHULIKIWA kwa sasa. Hatua iliyofikiwa: "${stageText}". Tafadhali endelea kuwa karibu na simu yako au wasiliana nasi kwa marejeleo kupitia ${officePhone}, Email: ${contactEmail} (${OFFICIAL_DOMAIN}). Asante.`;
}

export interface CustomerCsvRow {
  customer: Customer;
  loansCount: number;
  latestStartDate?: string;
  latestEndDate?: string;
  totalLoaned: number;
  totalPaid: number;
  totalRemaining: number;
  statusLabel: string;
}

function escapeCsvCell(value: string | number | boolean | undefined): string {
  const str = String(value ?? '');
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function downloadCustomersCsv(rows: CustomerCsvRow[], companyName: string): void {
  const headers = [
    'Na.',
    'Jina Kamili',
    'Namba ya Simu',
    'Barua Pepe (Email)',
    'Kitambulisho (NIDA/Kura)',
    'Mtaa',
    'Wilaya',
    'Kazi / Biashara',
    'Jina la Mdhamini',
    'Simu ya Mdhamini',
    'Mtaa wa Mdhamini',
    'Wilaya ya Mdhamini',
    'Dhamana',
    'Benki',
    'Akaunti ya Benki',
    'Mtumishi wa Serikali',
    'Check Number',
    'Idadi ya Mikopo',
    'Tarehe ya Kuanza Mkopo',
    'Tarehe ya Mwisho wa Mkopo',
    'Jumla ya Mkopo (TZS)',
    'Kiasi Alicholipa (TZS)',
    'Salio Anachodaiwa (TZS)',
    'Hali',
  ];

  const lines = [
    headers.map((h) => escapeCsvCell(h)).join(','),
    ...rows.map((row, idx) =>
      [
        idx + 1,
        row.customer.fullName,
        row.customer.phone,
        row.customer.email || '',
        row.customer.idNumber || '',
        row.customer.street,
        row.customer.district,
        row.customer.occupation || '',
        row.customer.witnessName,
        row.customer.witnessPhone,
        row.customer.witnessStreet || '',
        row.customer.witnessDistrict || '',
        row.customer.collateral || '',
        row.customer.bankName || '',
        row.customer.bankAccountNumber || '',
        row.customer.isGovernmentEmployee ? 'Ndiyo' : 'Hapana',
        row.customer.checkNumber || '',
        row.loansCount,
        row.latestStartDate ? formatDateSW(row.latestStartDate) : '-',
        row.latestEndDate ? formatDateSW(row.latestEndDate) : '-',
        Math.round(row.totalLoaned),
        Math.round(row.totalPaid),
        Math.round(row.totalRemaining),
        row.statusLabel,
      ]
        .map((cell) => escapeCsvCell(cell))
        .join(','),
    ),
  ];

  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const slug = (companyName || 'mm-microfinance')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}-orodha-wateja-${todayISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

