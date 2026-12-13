import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  Copy,
  ExternalLink,
  Mail,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  Wifi,
} from 'lucide-react';
import {
  CompanySettings,
  Customer,
  Loan,
  LoanApplication,
  MessageChannel,
  MessageLog,
  RepaymentReminderQueueItem,
  TomorrowReminderItem,
} from '../types';
import {
  buildAutoSmsLogPrefix,
  buildDueTodayReminderMessage,
  buildLoanProcessingMessage,
  buildOverdueReminderMessage,
  buildTomorrowReminderMessage,
  formatDateSW,
  formatTZS,
  getLoanPaidTotal,
  getLoanRemainingBalance,
  getRepaymentReminderBuckets,
  LOAN_PROGRESS_STAGES,
  normalizeTzSmsPhone,
  todayISO,
  tomorrowISO,
} from '../utils/finance';
import {
  buildMailtoHref,
  markAutoSmsDispatchedLocally,
  PushPermissionState,
} from '../services/notifications';
import { formatFirestoreErrorForUser } from '../services/dataStore';
import {
  analyzeSmsText,
  detectTzNetworkLabel,
  fetchSmsGatewayStatus,
  fetchSmsLogs,
  normalizeToGsm7,
  retrySmsDispatchViaApi,
  sendBulkSmsViaApi,
  sendSmsViaApi,
  sendTestSmsViaApi,
  SendSmsResult,
  simulateSmsWebhookReceipt,
  SmsDispatchRecord,
  SmsGatewayStatus,
  SmsVerifyConnectionResult,
  verifySmsGatewayConnection,
} from '../services/smsApi';

interface MessagingViewProps {
  customers: Customer[];
  loans: Loan[];
  loanApplications: LoanApplication[];
  company: CompanySettings;
  messageLogs: MessageLog[];
  tomorrowReminders: TomorrowReminderItem[];
  autoPushEnabled: boolean;
  autoSmsEnabled: boolean;
  autoReceiptSmsEnabled: boolean;
  autoLoanApprovalSmsEnabled: boolean;
  pushPermission: PushPermissionState;
  preselectedCustomerId?: string | null;
  onRequestPushPermission: () => Promise<void>;
  onToggleAutoPush: (enabled: boolean) => void;
  onToggleAutoSms: (enabled: boolean) => void;
  onToggleAutoReceiptSms: (enabled: boolean) => void;
  onToggleAutoLoanApprovalSms: (enabled: boolean) => void;
  onSendPushReminder: (item: TomorrowReminderItem) => Promise<void>;
  onSendAllPushReminders: () => Promise<void>;
  onLogEmailReminder: (item: TomorrowReminderItem) => Promise<void>;
  onUpdateCustomerEmail: (customer: Customer, email: string) => Promise<void>;
  onLogMessage: (payload: {
    customerId: string;
    channel: MessageChannel;
    recipientPhone: string;
    messageBody: string;
    amountPaidSnapshot: number;
    amountOwedSnapshot: number;
  }) => Promise<void>;
}

export const MessagingView: React.FC<MessagingViewProps> = ({
  customers,
  loans,
  loanApplications,
  company,
  messageLogs,
  tomorrowReminders,
  autoPushEnabled,
  autoSmsEnabled,
  autoReceiptSmsEnabled,
  autoLoanApprovalSmsEnabled,
  pushPermission,
  preselectedCustomerId,
  onRequestPushPermission,
  onToggleAutoPush,
  onToggleAutoSms,
  onToggleAutoReceiptSms,
  onToggleAutoLoanApprovalSms,
  onSendPushReminder,
  onSendAllPushReminders,
  onLogEmailReminder,
  onUpdateCustomerEmail,
  onLogMessage,
}) => {
  const pendingApps = useMemo(
    () => loanApplications.filter((a) => a.status === 'pending'),
    [loanApplications],
  );

  const [recipientMode, setRecipientMode] = useState<'customer' | 'online_applicant'>(() =>
    customers.length === 0 && pendingApps.length > 0 ? 'online_applicant' : 'customer',
  );
  const [selectedId, setSelectedId] = useState(
    preselectedCustomerId || customers[0]?.id || '',
  );
  const [selectedAppId, setSelectedAppId] = useState(pendingApps[0]?.id || '');
  const [templateKind, setTemplateKind] = useState<
    'tomorrow' | 'processing' | 'stage_update' | 'reminder' | 'balance' | 'overdue' | 'thanks'
  >('tomorrow');
  const [selectedLoanStage, setSelectedLoanStage] = useState<string>(LOAN_PROGRESS_STAGES[1]);
  const [customStageNote, setCustomStageNote] = useState('');
  const [messageText, setMessageText] = useState('');
  const [copied, setCopied] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);
  const [emailSavedNotice, setEmailSavedNotice] = useState('');
  const [emailError, setEmailError] = useState('');

  // SMS Gateway API state
  const [smsGateway, setSmsGateway] = useState<SmsGatewayStatus | null>(null);
  const [loadingSmsStatus, setLoadingSmsStatus] = useState(false);
  const [verifyingConn, setVerifyingConn] = useState(false);
  const [connDiagnostic, setConnDiagnostic] = useState<SmsVerifyConnectionResult | null>(null);
  const [sendingSmsApi, setSendingSmsApi] = useState(false);
  const [sendingQueueSms, setSendingQueueSms] = useState(false);
  const [sendingSingleQueueKey, setSendingSingleQueueKey] = useState<string | null>(null);
  const [reminderQueueTab, setReminderQueueTab] = useState<'today' | 'tomorrow' | 'overdue'>('today');
  const [requireLiveOnly, setRequireLiveOnly] = useState(false);
  const [smsNotice, setSmsNotice] = useState('');
  const [smsError, setSmsError] = useState('');
  const [testPhone, setTestPhone] = useState('');
  const [testMessage, setTestMessage] = useState('');
  const [sendingTestSms, setSendingTestSms] = useState(false);
  const [testSmsResult, setTestSmsResult] = useState<SendSmsResult | null>(null);
  const [showApiDetails, setShowApiDetails] = useState(false);
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'accepted' | 'delivered' | 'failed'>('all');
  const [logSearchQuery, setLogSearchQuery] = useState('');
  const [filteredLogs, setFilteredLogs] = useState<SmsDispatchRecord[] | null>(null);
  const [retryingDispatchId, setRetryingDispatchId] = useState<string | null>(null);
  const [webhookTestingRef, setWebhookTestingRef] = useState<string | null>(null);

  // Bulk SMS composer state
  const [bulkSelectedCustomerIds, setBulkSelectedCustomerIds] = useState<Set<string>>(new Set());
  const [bulkMessageTemplate, setBulkMessageTemplate] = useState(
    `Habari {JINA}, huu ni ujumbe kutoka ${company.companyName}. Salio lako la mkopo ni {SALIO}. Kwa msaada wasiliana nasi kupitia ${company.phone}.`,
  );
  const [sendingBulkSms, setSendingBulkSms] = useState(false);
  const [bulkResultMsg, setBulkResultMsg] = useState('');

  const loadSmsStatus = async (checkBalance = false) => {
    setLoadingSmsStatus(true);
    try {
      const status = await fetchSmsGatewayStatus(checkBalance);
      setSmsGateway(status);
    } catch {
      // Non-blocking
    } finally {
      setLoadingSmsStatus(false);
    }
  };

  useEffect(() => {
    void loadSmsStatus(false);
  }, []);

  useEffect(() => {
    if (!showApiDetails) return;
    let cancelled = false;
    void fetchSmsLogs(logStatusFilter, logSearchQuery)
      .then((res) => {
        if (!cancelled) setFilteredLogs(res.logs);
      })
      .catch(() => {
        // Fallback to recentDispatches
      });
    return () => {
      cancelled = true;
    };
  }, [showApiDetails, logStatusFilter, logSearchQuery, smsGateway?.totalDispatchedToday, smsGateway?.totalFailedToday]);

  const handleVerifySmsConnection = async () => {
    setVerifyingConn(true);
    setSmsError('');
    try {
      const diag = await verifySmsGatewayConnection();
      setConnDiagnostic(diag);
      void loadSmsStatus(true);
    } catch (err) {
      setSmsError(err instanceof Error ? err.message : 'Imeshindwa kukagua muunganisho wa SMS API.');
    } finally {
      setVerifyingConn(false);
    }
  };

  const handleRetrySmsDispatch = async (dispatchId: string) => {
    setRetryingDispatchId(dispatchId);
    setSmsError('');
    setSmsNotice('');
    try {
      const res = await retrySmsDispatchViaApi(dispatchId);
      setSmsNotice(`Imetumwa tena: ${res.statusMessage}`);
      await loadSmsStatus(false);
      const logsRes = await fetchSmsLogs(logStatusFilter, logSearchQuery);
      setFilteredLogs(logsRes.logs);
    } catch (err) {
      setSmsError(err instanceof Error ? err.message : 'Imeshindwa kutuma tena SMS.');
    } finally {
      setRetryingDispatchId(null);
    }
  };

  const handleSimulateDlr = async (ref: string) => {
    setWebhookTestingRef(ref);
    setSmsError('');
    try {
      await simulateSmsWebhookReceipt(ref, 'delivered');
      setSmsNotice(`Uthibitisho wa kupokelewa (DLR) kwa rejea ${ref} umerekodiwa.`);
      await loadSmsStatus(false);
      const logsRes = await fetchSmsLogs(logStatusFilter, logSearchQuery);
      setFilteredLogs(logsRes.logs);
    } catch (err) {
      setSmsError(err instanceof Error ? err.message : 'Imeshindwa kuthibitisha DLR.');
    } finally {
      setWebhookTestingRef(null);
    }
  };

  useEffect(() => {
    if (preselectedCustomerId) {
      setRecipientMode('customer');
      setSelectedId(preselectedCustomerId);
    } else if (!selectedId && customers[0]) {
      setSelectedId(customers[0].id);
    }
  }, [preselectedCustomerId, customers, selectedId]);

  useEffect(() => {
    if (!selectedAppId && pendingApps[0]) {
      setSelectedAppId(pendingApps[0].id);
    }
  }, [pendingApps, selectedAppId]);

  const selectedCustomer = useMemo(
    () =>
      recipientMode === 'customer'
        ? customers.find((c) => c.id === selectedId) || customers[0]
        : undefined,
    [recipientMode, customers, selectedId],
  );

  const selectedApplicant = useMemo(
    () =>
      recipientMode === 'online_applicant'
        ? pendingApps.find((a) => a.id === selectedAppId) || pendingApps[0]
        : undefined,
    [recipientMode, pendingApps, selectedAppId],
  );

  const activeRecipient = selectedCustomer
    ? {
        id: selectedCustomer.id,
        fullName: selectedCustomer.fullName,
        phone: selectedCustomer.phone,
        email: selectedCustomer.email || '',
        isRegisteredCustomer: true,
      }
    : selectedApplicant
      ? {
          id: selectedApplicant.id,
          fullName: selectedApplicant.fullName,
          phone: selectedApplicant.phone,
          email: selectedApplicant.email || '',
          isRegisteredCustomer: false,
        }
      : null;

  useEffect(() => {
    setEmailInput(activeRecipient?.email || '');
    setEmailSavedNotice('');
    setEmailError('');
  }, [activeRecipient?.id, activeRecipient?.email]);

  const financialSnapshot = useMemo(() => {
    if (!selectedCustomer) {
      return {
        totalLoan: selectedApplicant?.requestedAmount || 0,
        totalPaid: 0,
        totalOwed: selectedApplicant?.requestedAmount || 0,
        latestLoan: undefined as Loan | undefined,
      };
    }
    const custLoans = loans.filter((l) => l.customerId === selectedCustomer.id);
    const totalLoan = custLoans.reduce((s, l) => s + l.totalDue, 0);
    const totalPaid = custLoans.reduce((s, l) => s + getLoanPaidTotal(l), 0);
    const totalOwed = custLoans.reduce((s, l) => s + getLoanRemainingBalance(l), 0);
    return {
      totalLoan,
      totalPaid,
      totalOwed,
      latestLoan: custLoans[0],
    };
  }, [selectedCustomer, selectedApplicant, loans]);

  const selectedTomorrowItem = useMemo(
    () =>
      selectedCustomer
        ? tomorrowReminders.find((r) => r.customer.id === selectedCustomer.id)
        : undefined,
    [selectedCustomer, tomorrowReminders],
  );

  useEffect(() => {
    if (!activeRecipient) {
      setMessageText('');
      return;
    }
    const name = activeRecipient.fullName;
    const paidStr = formatTZS(financialSnapshot.totalPaid);
    const owedStr = formatTZS(financialSnapshot.totalOwed);
    const endDateStr = financialSnapshot.latestLoan
      ? formatDateSW(financialSnapshot.latestLoan.endDate)
      : '-';
    const penaltyPct = financialSnapshot.latestLoan?.penaltyPercent ?? company.defaultPenaltyPercent;
    const stageDisplay = customStageNote.trim() || selectedLoanStage;

    if (templateKind === 'processing' || templateKind === 'stage_update') {
      const amountRef = selectedApplicant?.requestedAmount || financialSnapshot.latestLoan?.principal;
      if (templateKind === 'processing') {
        setMessageText(
          buildLoanProcessingMessage(
            name,
            company.companyName,
            stageDisplay,
            company.phone,
            amountRef,
          ),
        );
      } else {
        setMessageText(
          `Habari ${name}, tunakukumbusha hatua tuliyofikia kwenye mkopo wako (${company.companyName}): "${stageDisplay}". Mkopo wako unaendelea kushughulikiwa vizuri. Kwa marejeleo au maswali piga simu/WhatsApp ${company.phone}.`,
        );
      }
      return;
    }

    if (templateKind === 'tomorrow') {
      if (selectedTomorrowItem) {
        setMessageText(
          buildTomorrowReminderMessage(
            name,
            company.companyName,
            selectedTomorrowItem.installmentRemaining,
            selectedTomorrowItem.dueDate,
            selectedTomorrowItem.totalPaid,
            selectedTomorrowItem.totalOwed,
            company.phone,
          ),
        );
      } else {
        setMessageText(
          `Habari ${name}, huu ni ukumbusho kutoka ${company.companyName} siku moja kabla ya rejesho lako. Hadi sasa umeshalipa ${paidStr} na salio unalodaiwa ni ${owedStr}. Tafadhali jiandae kukamilisha rejesho lako kwa wakati (Mwisho: ${endDateStr}). Simu: ${company.phone}.`,
        );
      }
    } else if (templateKind === 'reminder') {
      setMessageText(
        `Habari ${name}, huu ni ukumbusho kutoka ${company.companyName}. Hadi sasa umeshalipa ${paidStr} na kiasi unachodaiwa ni ${owedStr}. Tafadhali kamilisha rejesho lako kabla ya ${endDateStr}. Asante.`,
      );
    } else if (templateKind === 'balance') {
      setMessageText(
        `Habari ${name}, taarifa yako ya mkopo ${company.companyName}: Jumla ya mkopo ni ${formatTZS(financialSnapshot.totalLoan)}, Kiasi ulicholipa ni ${paidStr}, na Salio unalodaiwa ni ${owedStr}. Mawasiliano: ${company.phone}.`,
      );
    } else if (templateKind === 'overdue') {
      setMessageText(
        `TAARIFA MUHIMU ${name} (${company.companyName}): Muda wa rejesho lako umepita. Umeshalipa ${paidStr} na bado unadaiwa ${owedStr}. Tafadhali lipa haraka kuepuka adhabu ya ${penaltyPct}% kulingana na mkataba wetu. Simu: ${company.phone}.`,
      );
    } else {
      setMessageText(
        `Asante sana ${name} kwa kufanya rejesho lako na ${company.companyName}. Jumla uliyolipa hadi sasa ni ${paidStr} na salio lililobaki ni ${owedStr}.`,
      );
    }
  }, [
    activeRecipient,
    selectedApplicant,
    financialSnapshot,
    selectedTomorrowItem,
    templateKind,
    selectedLoanStage,
    customStageNote,
    company,
  ]);

  const normalizedPhone = activeRecipient ? normalizeTzSmsPhone(activeRecipient.phone) : '';
  const activeRecipientCarrier = activeRecipient
    ? detectTzNetworkLabel(activeRecipient.phone)
    : null;
  const whatsappUrl = normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(messageText)}`
    : '#';
  const smsUrl = normalizedPhone
    ? `sms:+${normalizedPhone}?body=${encodeURIComponent(messageText)}`
    : '#';
  const cleanRecipientEmail = emailInput.trim();
  const mailtoUrl = cleanRecipientEmail
    ? buildMailtoHref(
        cleanRecipientEmail,
        templateKind === 'processing' || templateKind === 'stage_update'
          ? `Hatua ya Mkopo Wako - ${company.companyName}`
          : `Ukumbusho wa Rejesho la Mkopo - ${company.companyName}`,
        messageText,
      )
    : '';

  const handleDispatchLog = async (channel: MessageChannel) => {
    if (!activeRecipient || !messageText.trim()) return;
    if (!activeRecipient.isRegisteredCustomer) {
      setSmsNotice(`Ujumbe wa hatua ya mkopo umeandaliwa kwa mwombaji ${activeRecipient.fullName}.`);
      return;
    }
    await onLogMessage({
      customerId: activeRecipient.id,
      channel,
      recipientPhone:
        channel === 'email' && cleanRecipientEmail
          ? cleanRecipientEmail
          : activeRecipient.phone,
      messageBody: messageText.trim(),
      amountPaidSnapshot: financialSnapshot.totalPaid,
      amountOwedSnapshot: financialSnapshot.totalOwed,
    });
  };

  const handleSaveCustomerEmail = async () => {
    if (!selectedCustomer) return;
    setSavingEmail(true);
    setEmailSavedNotice('');
    setEmailError('');
    try {
      await onUpdateCustomerEmail(selectedCustomer, emailInput.trim());
      setEmailSavedNotice('Barua pepe imehifadhiwa.');
    } catch (err) {
      setEmailError(formatFirestoreErrorForUser(err));
    } finally {
      setSavingEmail(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      try {
        await handleDispatchLog('social');
      } catch (err) {
        setSmsError(formatFirestoreErrorForUser(err));
      }
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const customerSnapshots = useMemo(() => {
    const map = new Map<string, { paid: number; owed: number; hasActive: boolean; hasOverdue: boolean }>();
    const today = todayISO();
    for (const c of customers) {
      const cLoans = loans.filter((l) => l.customerId === c.id);
      const paid = cLoans.reduce((s, l) => s + getLoanPaidTotal(l), 0);
      const owed = cLoans.reduce((s, l) => s + getLoanRemainingBalance(l), 0);
      const hasActive = cLoans.some((l) => l.status !== 'completed' && getLoanRemainingBalance(l) > 0);
      const hasOverdue = cLoans.some(
        (l) => l.status !== 'completed' && getLoanRemainingBalance(l) > 0 && (l.status === 'overdue' || l.endDate < today),
      );
      map.set(c.id, { paid, owed, hasActive, hasOverdue });
    }
    return map;
  }, [customers, loans]);

  const buildQueueReminderText = (item: RepaymentReminderQueueItem): string => {
    if (item.category === 'today') {
      return buildDueTodayReminderMessage(
        item.customer.fullName,
        company.companyName,
        item.installmentRemaining,
        item.dueDate,
        item.totalPaid,
        item.totalOwed,
        company.phone,
      );
    }
    if (item.category === 'tomorrow') {
      return buildTomorrowReminderMessage(
        item.customer.fullName,
        company.companyName,
        item.installmentRemaining,
        item.dueDate,
        item.totalPaid,
        item.totalOwed,
        company.phone,
      );
    }
    return buildOverdueReminderMessage(
      item.customer.fullName,
      company.companyName,
      item.installmentRemaining,
      item.dueDate,
      item.daysOverdue,
      item.totalPaid,
      item.totalOwed,
      company.phone,
      item.loan.penaltyPercent ?? company.defaultPenaltyPercent,
    );
  };

  const handleSendSingleSmsApi = async () => {
    if (!activeRecipient || !messageText.trim()) return;
    if (!normalizedPhone) {
      setSmsError(
        'Namba ya simu si ya Tanzania au si sahihi. Tumia mfumo wa 07XXXXXXXX, 06XXXXXXXX au +2557XXXXXXXX.',
      );
      return;
    }
    setSendingSmsApi(true);
    setSmsError('');
    setSmsNotice('');
    try {
      const res = await sendSmsViaApi(
        {
          customerId: activeRecipient.id,
          customerName: activeRecipient.fullName,
          recipientPhone: activeRecipient.phone,
          messageBody: messageText.trim(),
        },
        'manual',
        requireLiveOnly,
      );
      if (activeRecipient.isRegisteredCustomer) {
        await onLogMessage({
          customerId: activeRecipient.id,
          channel: 'sms',
          recipientPhone: res.recipientPhone || `+${normalizedPhone}`,
          messageBody: `[Ref: ${res.gatewayReference}] ${messageText.trim()}`,
          amountPaidSnapshot: financialSnapshot.totalPaid,
          amountOwedSnapshot: financialSnapshot.totalOwed,
        });
      }
      setSmsNotice(res.statusMessage);
      void loadSmsStatus(false);
    } catch (err) {
      setSmsError(err instanceof Error ? err.message : 'Imeshindwa kutuma SMS kupitia API.');
    } finally {
      setSendingSmsApi(false);
    }
  };

  const handleSendTestSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPhone.trim()) return;
    if (!normalizeTzSmsPhone(testPhone)) {
      setSmsError('Weka namba halali ya Tanzania (mfano 0712345678, 0655123456 au +255712345678).');
      return;
    }
    setSendingTestSms(true);
    setSmsError('');
    setSmsNotice('');
    setTestSmsResult(null);
    try {
      const res = await sendTestSmsViaApi(
        testPhone.trim(),
        testMessage.trim() || undefined,
        undefined,
        requireLiveOnly,
      );
      setTestSmsResult(res);
      setSmsNotice(res.statusMessage);
      void loadSmsStatus(false);
    } catch (err) {
      setSmsError(err instanceof Error ? err.message : 'Imeshindwa kutuma SMS ya majaribio.');
    } finally {
      setSendingTestSms(false);
    }
  };

  const handleSendQueueSmsSingle = async (item: RepaymentReminderQueueItem) => {
    if (!item.hasValidSmsPhone) {
      setSmsError(
        `Namba ya ${item.customer.fullName} (${item.customer.phone}) si namba halali ya Tanzania (+255). Hariri wasifu wake kwanza.`,
      );
      return;
    }
    const rowKey = `${item.category}_${item.loan.id}_${item.periodNumber}`;
    setSendingSingleQueueKey(rowKey);
    setSmsError('');
    setSmsNotice('');
    const todayStr = todayISO();
    const body = buildQueueReminderText(item);
    const triggerType = item.category === 'tomorrow' ? 'auto_24h' : 'manual';
    try {
      const res = await sendSmsViaApi(
        {
          customerId: item.customer.id,
          customerName: item.customer.fullName,
          recipientPhone: item.customer.phone,
          messageBody: body,
        },
        triggerType,
        requireLiveOnly,
      );
      if (item.category === 'tomorrow') {
        markAutoSmsDispatchedLocally(
          todayStr,
          item.loan.id,
          item.periodNumber,
          res.gatewayReference,
        );
      }
      const prefix =
        item.category === 'tomorrow'
          ? buildAutoSmsLogPrefix(item.loan.id, item.periodNumber, res.gatewayReference)
          : `[Ref: ${res.gatewayReference}]`;
      await onLogMessage({
        customerId: item.customer.id,
        channel: 'sms',
        recipientPhone: res.recipientPhone || `+${item.normalizedTzPhone}`,
        messageBody: `${prefix} ${body}`.slice(0, 1000),
        amountPaidSnapshot: item.totalPaid,
        amountOwedSnapshot: item.totalOwed,
      });
      setSmsNotice(res.statusMessage);
      void loadSmsStatus(false);
    } catch (err) {
      setSmsError(err instanceof Error ? err.message : 'Imeshindwa kutuma SMS.');
    } finally {
      setSendingSingleQueueKey(null);
    }
  };

  const handleSendQueueSmsAll = async (queueItems: RepaymentReminderQueueItem[]) => {
    const validItems = queueItems.filter((item) => item.hasValidSmsPhone);
    if (validItems.length === 0) {
      setSmsError('Hakuna mteja mwenye namba halali ya Tanzania (+255) kwenye orodha hii.');
      return;
    }
    setSendingQueueSms(true);
    setSmsError('');
    setSmsNotice('');
    const todayStr = todayISO();
    const triggerType = reminderQueueTab === 'tomorrow' ? 'auto_24h' : 'manual';
    try {
      const payloadItems = validItems.map((item) => ({
        customerId: item.customer.id,
        customerName: item.customer.fullName,
        recipientPhone: item.customer.phone,
        messageBody: buildQueueReminderText(item),
      }));
      const batchRes = await sendBulkSmsViaApi(
        payloadItems,
        triggerType,
        undefined,
        requireLiveOnly,
      );
      for (let i = 0; i < batchRes.results.length; i++) {
        const r = batchRes.results[i];
        if (!r.success) continue;
        const orig = validItems[i];
        if (orig.category === 'tomorrow') {
          markAutoSmsDispatchedLocally(
            todayStr,
            orig.loan.id,
            orig.periodNumber,
            r.gatewayReference,
          );
        }
        const prefix =
          orig.category === 'tomorrow'
            ? buildAutoSmsLogPrefix(orig.loan.id, orig.periodNumber, r.gatewayReference)
            : `[Ref: ${r.gatewayReference}]`;
        await onLogMessage({
          customerId: orig.customer.id,
          channel: 'sms',
          recipientPhone: r.recipientPhone || `+${orig.normalizedTzPhone}`,
          messageBody: `${prefix} ${payloadItems[i].messageBody}`.slice(0, 1000),
          amountPaidSnapshot: orig.totalPaid,
          amountOwedSnapshot: orig.totalOwed,
        });
      }
      const tabLabel =
        reminderQueueTab === 'today'
          ? 'marejesho ya leo'
          : reminderQueueTab === 'tomorrow'
            ? 'masaa 24 kabla'
            : 'waliochelewa';
      setSmsNotice(
        `SMS ${batchRes.totalSent} za ukumbusho (${tabLabel}) zimetumwa kwenda namba za Tanzania${
          batchRes.totalFailed > 0 ? ` (${batchRes.totalFailed} zimeshindikana)` : ''
        }.`,
      );
      void loadSmsStatus(false);
    } catch (err) {
      setSmsError(err instanceof Error ? err.message : 'Imeshindwa kutuma SMS za kundi.');
    } finally {
      setSendingQueueSms(false);
    }
  };

  const toggleBulkCustomer = (custId: string) => {
    setBulkSelectedCustomerIds((prev) => {
      const next = new Set(prev);
      if (next.has(custId)) next.delete(custId);
      else next.add(custId);
      return next;
    });
  };

  const selectBulkGroup = (mode: 'all' | 'active' | 'overdue' | 'none') => {
    if (mode === 'none') {
      setBulkSelectedCustomerIds(new Set());
      return;
    }
    const ids = customers
      .filter((c) => {
        if (!normalizeTzSmsPhone(c.phone)) return false;
        if (mode === 'all') return true;
        const snap = customerSnapshots.get(c.id);
        if (mode === 'active') return Boolean(snap?.hasActive);
        return Boolean(snap?.hasOverdue);
      })
      .map((c) => c.id);
    setBulkSelectedCustomerIds(new Set(ids));
  };

  const handleSendBulkCustomSms = async () => {
    const selectedCusts = customers.filter(
      (c) => bulkSelectedCustomerIds.has(c.id) && Boolean(normalizeTzSmsPhone(c.phone)),
    );
    if (selectedCusts.length === 0 || !bulkMessageTemplate.trim()) {
      setSmsError('Chagua angalau mteja mmoja mwenye namba halali ya Tanzania (+255).');
      return;
    }
    setSendingBulkSms(true);
    setBulkResultMsg('');
    setSmsError('');
    try {
      const payloadItems = selectedCusts.map((c) => {
        const snap = customerSnapshots.get(c.id) || { paid: 0, owed: 0 };
        const personalized = bulkMessageTemplate
          .replace(/\{JINA\}/gi, c.fullName)
          .replace(/\{SALIO\}/gi, formatTZS(snap.owed))
          .replace(/\{ALICHOLIPA\}/gi, formatTZS(snap.paid));
        return {
          customerId: c.id,
          customerName: c.fullName,
          recipientPhone: c.phone,
          messageBody: personalized,
        };
      });

      const batchRes = await sendBulkSmsViaApi(payloadItems, 'manual', undefined, requireLiveOnly);
      for (let i = 0; i < batchRes.results.length; i++) {
        const r = batchRes.results[i];
        if (!r.success) continue;
        const c = selectedCusts[i];
        const snap = customerSnapshots.get(c.id) || { paid: 0, owed: 0 };
        await onLogMessage({
          customerId: c.id,
          channel: 'sms',
          recipientPhone: r.recipientPhone || c.phone,
          messageBody: `[Ref: ${r.gatewayReference}] ${payloadItems[i].messageBody}`,
          amountPaidSnapshot: snap.paid,
          amountOwedSnapshot: snap.owed,
        });
      }
      setBulkResultMsg(
        `SMS ${batchRes.totalSent} kati ya ${selectedCusts.length} zimetumwa kupitia API${
          batchRes.totalFailed > 0 ? ` (${batchRes.totalFailed} namba zina hitilafu)` : ''
        }.`,
      );
      setBulkSelectedCustomerIds(new Set());
      void loadSmsStatus(false);
    } catch (err) {
      setSmsError(err instanceof Error ? err.message : 'Hitilafu ya kutuma SMS kwa kundi.');
    } finally {
      setSendingBulkSms(false);
    }
  };

  const todayDateKey = todayISO();
  const todayDateStr = formatDateSW(todayDateKey);
  const tomorrowDateStr = formatDateSW(tomorrowISO(todayDateKey));
  const reminderBuckets = useMemo(
    () => getRepaymentReminderBuckets(loans, customers, messageLogs, todayDateKey),
    [loans, customers, messageLogs, todayDateKey],
  );
  const activeQueueItems =
    reminderQueueTab === 'today'
      ? reminderBuckets.dueToday
      : reminderQueueTab === 'tomorrow'
        ? reminderBuckets.dueTomorrow
        : reminderBuckets.overdue;
  const validTzQueueItems = useMemo(
    () => activeQueueItems.filter((item) => item.hasValidSmsPhone),
    [activeQueueItems],
  );
  const invalidTzQueueCount = activeQueueItems.length - validTzQueueItems.length;
  const validTzCustomerCount = useMemo(
    () => customers.filter((c) => Boolean(normalizeTzSmsPhone(c.phone))).length,
    [customers],
  );
  const messageAnalysis = useMemo(() => analyzeSmsText(messageText.trim()), [messageText]);
  const testMsgAnalysis = useMemo(() => analyzeSmsText(testMessage.trim()), [testMessage]);
  const bulkMsgAnalysis = useMemo(
    () => analyzeSmsText(bulkMessageTemplate.trim()),
    [bulkMessageTemplate],
  );
  const detectedTestCarrier = useMemo(() => detectTzNetworkLabel(testPhone), [testPhone]);
  const visibleDispatchLogs = filteredLogs ?? smsGateway?.recentDispatches ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Kituo cha Ujumbe, SMS API &amp; Arifa za Kiotomatiki
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tuma SMS za kawaida moja kwa moja kupitia API, arifa za Push, Email au WhatsApp kwa wateja
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs">
            <span className="text-slate-500">SMS API: </span>
            <span
              className={`font-semibold ${
                smsGateway?.mode === 'live_api' ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {smsGateway?.providerLabel || 'Gateway'} ({smsGateway?.mode === 'live_api' ? 'Live' : 'Sandbox'})
            </span>
            <span className="text-slate-400 mx-1.5">·</span>
            <span className="font-mono-num text-slate-700">
              Sender: {smsGateway?.senderId || 'MM-MICROFIN'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void loadSmsStatus(true)}
            disabled={loadingSmsStatus}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingSmsStatus ? 'animate-spin' : ''}`} />
            <span>Kagua SMS API &amp; Salio</span>
          </button>
        </div>
      </div>

      {smsNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{smsNotice}</span>
        </div>
      )}

      {smsError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
          {smsError}
        </div>
      )}

      {/* SMS API Gateway Hub, Balance Telemetry, Auto Rules, Test Dispatch & Delivery Log */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-700" />
              <span>Kituo cha SMS API (NextSMS, Beem Africa, Africa&apos;s Talking, Twilio &amp; Custom)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Fuatilia muunganisho wa SMS Gateway, kagua salio, simamia sheria za SMS za kiotomatiki, na tuma ujumbe wa majaribio.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRequireLiveOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                requireLiveOnly
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
              title="Ikibonyezwa, SMS haitatumwa kwa Sandbox bali kupitia Live Tanzania SMS Gateway pekee"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{requireLiveOnly ? 'Hali: Live Pekee' : 'Live + Sandbox'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleVerifySmsConnection()}
              disabled={verifyingConn}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
            >
              <Wifi className={`w-3.5 h-3.5 ${verifyingConn ? 'animate-pulse' : ''}`} />
              <span>{verifyingConn ? 'Inakagua...' : 'Kagua Muunganisho'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowApiDetails((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap"
            >
              {showApiDetails ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>
                {showApiDetails
                  ? 'Ficha Kumbukumbu & Usanidi'
                  : `Kumbukumbu & Usanidi wa API (${smsGateway?.recentDispatches?.length ?? 0})`}
              </span>
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {/* Live Tanzania SMS Gateway Readiness Banner */}
          {smsGateway && smsGateway.mode === 'live_api' ? (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">
                    Live Tanzania SMS Gateway Imewashwa ({smsGateway.providerLabel})
                  </span>{' '}
                  — Namba zote zinakaguliwa kwa kiwango cha Tanzania (+2556 / +2557: Vodacom, Yas/Tigo, Airtel, Halotel, TTCL) na ujumbe unaenda moja kwa moja kwenye simu za wateja.
                </div>
              </div>
              <span className="font-mono-num font-semibold text-emerald-800">
                Sender ID: {smsGateway.senderId}
              </span>
            </div>
          ) : smsGateway ? (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 space-y-1.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">
                    Mfumo upo kwenye Sandbox Mode ({smsGateway.providerLabel})
                  </span>{' '}
                  — Ili SMS zifike moja kwa moja kwenye simu za wateja wa Tanzania (+255), weka siri za mtoa huduma (mf. NextSMS Tanzania au Beem Africa) kwenye mipangilio ya seva (<strong>Settings → Secrets</strong>):{' '}
                  <code className="font-mono-num font-semibold bg-white/80 px-1.5 py-0.5 rounded border border-amber-200">
                    {(smsGateway.missingEnvVars && smsGateway.missingEnvVars.length > 0
                      ? smsGateway.missingEnvVars
                      : ['SMS_GATEWAY_API_KEY', 'SMS_GATEWAY_SECRET_VALUE', 'SMS_GATEWAY_SENDER_ID']
                    ).join(', ')}
                  </code>
                  . Bila siri hizi, unaweza pia kutumia kitufe cha <strong>Simu SMS</strong> kwenye kila mteja kutuma moja kwa moja kupitia simu yako.
                </div>
              </div>
            </div>
          ) : null}
          {/* Metrics Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="text-xs text-slate-500 font-medium">
                Mtoa Huduma (Provider)
              </div>
              <div className="mt-1 text-sm font-bold text-slate-900 truncate">
                {smsGateway?.providerLabel || 'Inapakia...'}
              </div>
              <div className="mt-0.5 text-xs">
                <span
                  className={`font-semibold ${
                    smsGateway?.mode === 'live_api' ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {smsGateway?.mode === 'live_api' ? 'Live Production API' : 'Sandbox Simulation'}
                </span>
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="text-xs text-slate-500 font-medium">
                Sender ID &amp; Usalama
              </div>
              <div className="mt-1 text-sm font-bold font-mono-num text-slate-900">
                {smsGateway?.senderId || 'MM-MICROFIN'}
              </div>
              <div className="mt-0.5 text-xs text-slate-600 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>
                  API Key:{' '}
                  <strong className={smsGateway?.apiKeyConfigured ? 'text-emerald-700' : 'text-amber-700'}>
                    {smsGateway?.apiKeyConfigured ? 'Imewekwa' : 'Haijawekwa'}
                  </strong>
                </span>
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="text-xs text-slate-500 font-medium">
                Utumaji wa Leo (API)
              </div>
              <div className="mt-1 text-lg font-bold font-mono-num text-slate-900">
                {smsGateway?.totalDispatchedToday ?? 0}{' '}
                <span className="text-xs font-normal text-slate-500">
                  · {smsGateway?.totalSegmentsToday ?? 0} sehemu
                </span>
              </div>
              <div className="mt-0.5 text-xs font-mono-num text-slate-500">
                Mafanikio {smsGateway?.successRatePct ?? 100}% · Kasi {smsGateway?.averageLatencyMs ?? 0}ms
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="text-xs text-slate-500 font-medium">
                Salio la SMS Gateway
              </div>
              <div className="mt-1 text-sm font-bold font-mono-num text-slate-900 truncate">
                {smsGateway?.balance?.available
                  ? smsGateway.balance.balanceText
                  : smsGateway?.mode === 'sandbox_api'
                    ? 'Sandbox (Bila Kikomo)'
                    : smsGateway?.balance?.supported
                      ? smsGateway.balance.error || 'Bofya Kagua Salio'
                      : 'Angalia Dashibodi ya Provider'}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {smsGateway?.signatureAlgorithm || 'HMAC-SHA256'} · Retry 3x
              </div>
            </div>
          </div>

          {connDiagnostic && (
            <div
              className={`p-3.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                connDiagnostic.connected
                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              <span>
                <strong>Ukaguzi wa Muunganisho ({connDiagnostic.providerLabel}):</strong>{' '}
                {connDiagnostic.message}
              </span>
              <span className="font-mono-num text-[11px] opacity-80">
                Muda wa majibu: {connDiagnostic.latencyMs}ms
              </span>
            </div>
          )}

          {/* Automated Event SMS Triggers Strip */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <span className="font-semibold text-slate-900">Vichocheo vya SMS Kiotomatiki:</span>{' '}
              <span className="text-slate-500">
                Chagua matukio yatakayotuma SMS moja kwa moja bila kubofya kila mara.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleAutoSms(!autoSmsEnabled)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                  autoSmsEnabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {autoSmsEnabled ? 'Masaa 24 Kabla: Imewashwa' : 'Masaa 24 Kabla: Imezimwa'}
              </button>
              <button
                type="button"
                onClick={() => onToggleAutoReceiptSms(!autoReceiptSmsEnabled)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                  autoReceiptSmsEnabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {autoReceiptSmsEnabled ? 'Risiti ya Malipo: Imewashwa' : 'Risiti ya Malipo: Imezimwa'}
              </button>
              <button
                type="button"
                onClick={() => onToggleAutoLoanApprovalSms(!autoLoanApprovalSmsEnabled)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                  autoLoanApprovalSmsEnabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {autoLoanApprovalSmsEnabled
                  ? 'Kuidhinisha Mkopo: Imewashwa'
                  : 'Kuidhinisha Mkopo: Imezimwa'}
              </button>
            </div>
          </div>

          {/* Test SMS Dispatch Bar */}
          <form
            onSubmit={(e) => void handleSendTestSms(e)}
            className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900">
                Jaribu SMS API (Tuma SMS ya Majaribio)
              </span>
              <span className="text-[11px] font-mono-num text-slate-600">
                {detectedTestCarrier
                  ? `Mtandao: ${detectedTestCarrier}`
                  : 'Weka namba ya Tanzania (mf. 0712345678 au 255712345678)'}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <input
                type="tel"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder="0712 345 678"
                className="md:col-span-3 px-3 py-2 text-xs font-mono-num bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <input
                type="text"
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                placeholder="Ujumbe wa majaribio (si lazima — ukiacha wazi ujumbe chaguo-msingi utatumika)"
                className="md:col-span-6 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="submit"
                disabled={sendingTestSms || !testPhone.trim()}
                className="md:col-span-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sendingTestSms ? 'Inatuma...' : 'Tuma SMS ya Majaribio'}</span>
              </button>
            </div>

            {testMessage.trim() && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <span className="font-mono-num">
                  {testMsgAnalysis.charsCount} herufi · {testMsgAnalysis.segmentsCount} SMS (
                  {testMsgAnalysis.encoding})
                  {testMsgAnalysis.encoding === 'UCS-2'
                    ? ' — Herufi maalum hupunguza kikomo hadi herufi 70 kwa SMS'
                    : ''}
                </span>
                {testMsgAnalysis.encoding === 'UCS-2' && (
                  <button
                    type="button"
                    onClick={() => setTestMessage((prev) => normalizeToGsm7(prev))}
                    className="inline-flex items-center gap-1 text-emerald-700 font-semibold hover:underline"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Safisha Herufi (GSM-7)</span>
                  </button>
                )}
              </div>
            )}

            {testSmsResult && (
              <div className="pt-2 border-t border-slate-200 text-xs text-emerald-800 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>Imetumwa ({testSmsResult.providerLabel || smsGateway?.providerLabel}):</strong>{' '}
                  {testSmsResult.recipientPhone} · {testSmsResult.carrier} · Ref:{' '}
                  <code className="font-mono-num font-semibold">{testSmsResult.gatewayReference}</code>
                </span>
                <span className="font-mono-num text-slate-600">
                  {testSmsResult.segmentsCount}x {testSmsResult.encoding} · {testSmsResult.latencyMs}ms · Sig:{' '}
                  {testSmsResult.signatureDigest.slice(0, 12)}…
                </span>
              </div>
            )}
          </form>

          {/* Collapsible Provider Env Setup & Searchable Dispatch Table */}
          {showApiDetails && (
            <div className="space-y-5 pt-2 border-t border-slate-200">
              {/* Filter & Search Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-xs font-semibold text-slate-900">
                  Kumbukumbu za Utumaji wa SMS API ({visibleDispatchLogs.length})
                </h4>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={logSearchQuery}
                      onChange={(e) => setLogSearchQuery(e.target.value)}
                      placeholder="Tafuta jina, simu, ref..."
                      className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'all', label: 'Zote' },
                        { id: 'accepted', label: 'Imetumwa' },
                        { id: 'delivered', label: 'Imepokelewa' },
                        { id: 'failed', label: 'Imeshindwa' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setLogStatusFilter(st.id)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap ${
                          logStatusFilter === st.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {visibleDispatchLogs.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg">
                  Hakuna rekodi za SMS zinazolingana na kichujio hiki. Tuma SMS ya majaribio au ukumbusho hapo juu kuona ripoti hapa.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Mpokeaji &amp; Mtandao</th>
                        <th className="px-3 py-2 font-semibold">Aina</th>
                        <th className="px-3 py-2 font-semibold">Sehemu &amp; Kasi</th>
                        <th className="px-3 py-2 font-semibold">Rejea (Gateway Ref)</th>
                        <th className="px-3 py-2 font-semibold">Hali</th>
                        <th className="px-3 py-2 font-semibold text-right">Hatua</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleDispatchLogs.slice(0, 20).map((rec) => (
                        <tr key={rec.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-900">{rec.customerName}</div>
                            <div className="font-mono-num text-slate-500">
                              {rec.recipientPhone} · {rec.carrier || '-'}
                            </div>
                            {rec.messagePreview && (
                              <div className="text-[11px] text-slate-500 truncate max-w-[240px]">
                                {rec.messagePreview}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                            {rec.triggerType === 'test'
                              ? 'Majaribio'
                              : rec.triggerType === 'auto_24h'
                                ? 'Auto 24h'
                                : rec.triggerType === 'receipt'
                                  ? 'Risiti'
                                  : rec.triggerType === 'loan_approved'
                                    ? 'Mkopo'
                                    : 'Kawaida'}
                          </td>
                          <td className="px-3 py-2 font-mono-num text-slate-700 whitespace-nowrap">
                            {rec.segmentsCount}x {rec.encoding || 'GSM-7'} · {rec.latencyMs ?? 0}ms
                          </td>
                          <td className="px-3 py-2 font-mono-num text-slate-700 whitespace-nowrap">
                            {rec.gatewayReference}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                rec.status === 'delivered'
                                  ? 'text-emerald-700'
                                  : rec.status === 'accepted'
                                    ? 'text-sky-700'
                                    : 'text-red-700'
                              }`}
                            >
                              {rec.status === 'delivered'
                                ? 'Imepokelewa'
                                : rec.status === 'accepted'
                                  ? 'Imetumwa'
                                  : 'Imeshindikana'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {rec.status === 'failed' ? (
                              <button
                                type="button"
                                disabled={retryingDispatchId === rec.id}
                                onClick={() => void handleRetrySmsDispatch(rec.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>
                                  {retryingDispatchId === rec.id ? 'Inatuma...' : 'Tuma Tena'}
                                </span>
                              </button>
                            ) : rec.status === 'accepted' && rec.gatewayMode === 'sandbox_api' ? (
                              <button
                                type="button"
                                disabled={webhookTestingRef === rec.gatewayReference}
                                onClick={() => void handleSimulateDlr(rec.gatewayReference)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Thibitisha DLR</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">Imekamilika</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Read-only Server Secrets Reference */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="text-xs font-semibold text-slate-900">
                  Watoa Huduma Wanaoungwa Mkono &amp; Siri za Seva (Server Environment Secrets)
                </div>
                <p className="text-xs text-slate-600">
                  Kwa usalama wa API Keys, weka siri hizi kwenye mipangilio ya seva (<strong>Settings → Secrets</strong>) badala ya kivinjari. Kila SMS ikishatumwa, mtoa huduma anaweza kutuma uthibitisho wa kupokelewa (Delivery Receipt) kwenda{' '}
                  <code className="font-mono-num text-slate-800">/api/sms/webhook</code> kwa kutumia{' '}
                  <code className="font-mono-num text-slate-800">X-SMS-Signature</code> au{' '}
                  <code className="font-mono-num text-slate-800">X-Webhook-Token</code>.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {(smsGateway?.supportedProviders || []).map((prov) => (
                    <div
                      key={prov.code}
                      className={`p-3 rounded-lg border text-xs ${
                        smsGateway?.provider === prov.code
                          ? 'bg-emerald-50/70 border-emerald-300'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="font-semibold text-slate-900 flex items-center justify-between gap-2">
                        <span>{prov.label}</span>
                        {smsGateway?.provider === prov.code && (
                          <span className="text-[11px] text-emerald-700 font-semibold">Inatumika</span>
                        )}
                      </div>
                      <div className="mt-1 text-[11px] font-mono-num text-slate-600 break-all">
                        {prov.requiredEnvVars.join(', ')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Unified Live Tanzania Repayment Reminder Queue (Today, Tomorrow 24h & Overdue) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Foleni ya Ukumbusho wa Marejesho (+255 Tanzania — Leo, Kesho &amp; Waliochelewa)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Leo ({todayDateStr}): <strong className="text-slate-800">{reminderBuckets.dueToday.length}</strong> · Kesho ({tomorrowDateStr}):{' '}
                <strong className="text-slate-800">{reminderBuckets.dueTomorrow.length}</strong> · Waliochelewa:{' '}
                <strong className="text-red-700">{reminderBuckets.overdue.length}</strong> · SMS Kiotomatiki (24h):{' '}
                <span className={`font-semibold ${autoSmsEnabled ? 'text-emerald-700' : 'text-slate-600'}`}>
                  {autoSmsEnabled ? 'Imewashwa' : 'Imezimwa'}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleAutoSms(!autoSmsEnabled)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                  autoSmsEnabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>
                  {autoSmsEnabled ? 'SMS Kiotomatiki (24h): Imewashwa' : 'Washa SMS Kiotomatiki (24h)'}
                </span>
              </button>

              {pushPermission !== 'granted' && pushPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={() => void onRequestPushPermission()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>Washa Push</span>
                </button>
              )}

              {pushPermission === 'granted' && (
                <button
                  type="button"
                  onClick={() => onToggleAutoPush(!autoPushEnabled)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                    autoPushEnabled
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>{autoPushEnabled ? 'Push: Imewashwa' : 'Washa Push'}</span>
                </button>
              )}

              {validTzQueueItems.length > 0 && (
                <button
                  type="button"
                  disabled={sendingQueueSms}
                  onClick={() => void handleSendQueueSmsAll(activeQueueItems)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {sendingQueueSms
                      ? 'Inatuma SMS...'
                      : `Tuma SMS kwa Wote (${validTzQueueItems.length})`}
                  </span>
                </button>
              )}

              {reminderQueueTab === 'tomorrow' && tomorrowReminders.length > 0 && (
                <button
                  type="button"
                  onClick={() => void onSendAllPushReminders()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 whitespace-nowrap"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>Tuma Push ({tomorrowReminders.length})</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setReminderQueueTab('today')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                  reminderQueueTab === 'today'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Wanaolipa Leo ({reminderBuckets.dueToday.length})
              </button>
              <button
                type="button"
                onClick={() => setReminderQueueTab('tomorrow')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                  reminderQueueTab === 'tomorrow'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Kesho / Masaa 24 ({reminderBuckets.dueTomorrow.length})
              </button>
              <button
                type="button"
                onClick={() => setReminderQueueTab('overdue')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                  reminderQueueTab === 'overdue'
                    ? 'bg-white text-red-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Waliochelewa ({reminderBuckets.overdue.length})
              </button>
            </div>

            {activeQueueItems.length > 0 && (
              <div className="text-xs text-slate-600 font-mono-num">
                Namba halali (+255):{' '}
                <strong className="text-emerald-700">{validTzQueueItems.length}</strong> / {activeQueueItems.length}
                {invalidTzQueueCount > 0 && (
                  <span className="text-red-700 ml-2">
                    ({invalidTzQueueCount} hazina namba sahihi ya TZ)
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {activeQueueItems.length === 0 ? (
          <div className="px-6 py-5 text-xs text-slate-500">
            {reminderQueueTab === 'today'
              ? `Hakuna mteja mwenye tarehe ya rejesho leo (${todayDateStr}).`
              : reminderQueueTab === 'tomorrow'
                ? `Hakuna mteja mwenye tarehe ya rejesho kesho (${tomorrowDateStr}). Kila kunapokuwa na rejesho ndani ya masaa 24 yajayo, mfumo hutuma SMS kiotomatiki kwenda namba ya Tanzania iliyohifadhiwa kwenye wasifu wa mteja.`
                : 'Hakuna mteja aliyechelewa rejesho kwa sasa.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {activeQueueItems.map((item) => {
              const rowKey = `${item.category}_${item.loan.id}_${item.periodNumber}`;
              const isSendingRow = sendingSingleQueueKey === rowKey;
              const msg = buildQueueReminderText(item);
              const tzCarrierLabel = detectTzNetworkLabel(item.customer.phone);
              const nativeSmsHref = item.normalizedTzPhone
                ? `sms:+${item.normalizedTzPhone}?body=${encodeURIComponent(msg)}`
                : '#';
              const matchingTomorrowItem =
                item.category === 'tomorrow'
                  ? tomorrowReminders.find(
                      (r) => r.loan.id === item.loan.id && r.periodNumber === item.periodNumber,
                    )
                  : undefined;
              const mailHref = item.customer.email
                ? buildMailtoHref(
                    item.customer.email,
                    `Ukumbusho wa Rejesho (${formatDateSW(item.dueDate)}) - ${company.companyName}`,
                    msg,
                  )
                : '';

              return (
                <div
                  key={rowKey}
                  className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50"
                >
                  <div className="text-xs space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">
                        {item.customer.fullName}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span
                        className={`font-semibold ${
                          !item.hasValidSmsPhone
                            ? 'text-red-700'
                            : item.alreadySmsedToday
                              ? 'text-emerald-700'
                              : item.category === 'overdue'
                                ? 'text-red-700'
                                : 'text-amber-700'
                        }`}
                      >
                        {!item.hasValidSmsPhone
                          ? 'Namba si ya Tanzania (+255)'
                          : item.alreadySmsedToday
                            ? 'SMS Imetumwa Leo'
                            : item.category === 'overdue'
                              ? `Amechelewa Siku ${item.daysOverdue}`
                              : item.category === 'today'
                                ? 'Rejesho la Leo'
                                : 'Inasubiri SMS (24h)'}
                      </span>
                      {tzCarrierLabel && (
                        <span className="font-mono-num text-[11px] px-2 py-0.5 bg-slate-100 text-slate-700 rounded border border-slate-200">
                          {tzCarrierLabel}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-500 font-mono-num">
                      Simu: {item.customer.phone || 'Haijawekwa'} · Awamu #{item.periodNumber} ({formatDateSW(item.dueDate)}) · Kiasi:{' '}
                      <strong className="text-slate-900">
                        {formatTZS(item.installmentRemaining)}
                      </strong>{' '}
                      · Salio Lote: <strong className="text-slate-700">{formatTZS(item.totalOwed)}</strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!item.hasValidSmsPhone || isSendingRow}
                      onClick={() => void handleSendQueueSmsSingle(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        {isSendingRow
                          ? 'Inatuma...'
                          : item.alreadySmsedToday
                            ? 'Tuma Tena'
                            : 'Tuma SMS'}
                      </span>
                    </button>

                    {item.hasValidSmsPhone && (
                      <a
                        href={nativeSmsHref}
                        onClick={() =>
                          void onLogMessage({
                            customerId: item.customer.id,
                            channel: 'sms',
                            recipientPhone: `+${item.normalizedTzPhone}`,
                            messageBody: msg,
                            amountPaidSnapshot: item.totalPaid,
                            amountOwedSnapshot: item.totalOwed,
                          }).catch((err) => setSmsError(formatFirestoreErrorForUser(err)))
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>Simu SMS</span>
                      </a>
                    )}

                    {matchingTomorrowItem && (
                      <button
                        type="button"
                        onClick={() => void onSendPushReminder(matchingTomorrowItem)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 whitespace-nowrap"
                      >
                        <Bell className="w-3.5 h-3.5" />
                        <span>{matchingTomorrowItem.alreadyPushedToday ? 'Push Tena' : 'Push'}</span>
                      </button>
                    )}

                    {item.customer.email ? (
                      <a
                        href={mailHref}
                        onClick={() => {
                          if (matchingTomorrowItem) {
                            void onLogEmailReminder(matchingTomorrowItem).catch((err) =>
                              setSmsError(formatFirestoreErrorForUser(err)),
                            );
                          } else {
                            void onLogMessage({
                              customerId: item.customer.id,
                              channel: 'email',
                              recipientPhone: item.customer.email || item.customer.phone,
                              messageBody: msg,
                              amountPaidSnapshot: item.totalPaid,
                              amountOwedSnapshot: item.totalOwed,
                            }).catch((err) => setSmsError(formatFirestoreErrorForUser(err)));
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 whitespace-nowrap"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Email</span>
                      </a>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => {
                        setRecipientMode('customer');
                        setSelectedId(item.customer.id);
                        setTemplateKind(
                          item.category === 'tomorrow'
                            ? 'tomorrow'
                            : item.category === 'overdue'
                              ? 'overdue'
                              : 'reminder',
                        );
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 border border-emerald-200 bg-emerald-50 rounded-md hover:bg-emerald-100 whitespace-nowrap"
                    >
                      Hariri Ujumbe
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {customers.length === 0 && pendingApps.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <MessageSquare className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-medium text-slate-700">
            Hakuna wateja waliosajiliwa au waombaji mtandaoni bado.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Sajili mteja kwanza au subiri ombi la mtandaoni ili uweze kutuma taarifa za hatua ya mkopo na salio kupitia WhatsApp, Email au SMS.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Composer */}
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            {/* Quick Stage & Processing Presets Banner */}
            <div className="p-4 bg-sky-50 border border-sky-200 rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-sky-950">
                  <Clock3 className="w-4 h-4 text-sky-700" />
                  <span>Ujumbe wa Hatua ya Mkopo &amp; Taarifa Kuwa Mkopo Unashughulikiwa</span>
                </div>
                <div className="inline-flex items-center gap-1 p-0.5 bg-white border border-sky-200 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setRecipientMode('customer')}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md ${
                      recipientMode === 'customer'
                        ? 'bg-sky-700 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Wateja ({customers.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRecipientMode('online_applicant');
                      setTemplateKind('processing');
                    }}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md ${
                      recipientMode === 'online_applicant'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Waombaji Mtandaoni ({pendingApps.length})
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-sky-900 mb-1">
                    Chagua Hatua Iliyofikiwa
                  </label>
                  <select
                    value={selectedLoanStage}
                    onChange={(e) => {
                      setSelectedLoanStage(e.target.value);
                      if (templateKind !== 'processing' && templateKind !== 'stage_update') {
                        setTemplateKind('processing');
                      }
                    }}
                    className="w-full px-3 py-1.5 text-xs border border-sky-300 rounded-lg bg-white text-slate-900"
                  >
                    {LOAN_PROGRESS_STAGES.map((stage) => (
                      <option key={stage} value={stage}>
                        {stage}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-sky-900 mb-1">
                    Au Andika Hatua Maalum (Si Lazima)
                  </label>
                  <input
                    type="text"
                    value={customStageNote}
                    onChange={(e) => {
                      setCustomStageNote(e.target.value);
                      if (e.target.value.trim() && templateKind !== 'processing' && templateKind !== 'stage_update') {
                        setTemplateKind('stage_update');
                      }
                    }}
                    placeholder="Mfano: Tunasubiri saini ya mdhamini"
                    className="w-full px-3 py-1.5 text-xs border border-sky-300 rounded-lg bg-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTemplateKind('processing')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                    templateKind === 'processing'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-800 border-sky-200 hover:bg-sky-100'
                  }`}
                >
                  Mkopo Unashughulikiwa
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateKind('stage_update')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                    templateKind === 'stage_update'
                      ? 'bg-sky-700 text-white border-sky-700'
                      : 'bg-white text-sky-900 border-sky-200 hover:bg-sky-100'
                  }`}
                >
                  Kumbusha Hatua Iliyofikiwa
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {recipientMode === 'online_applicant'
                    ? 'Chagua Mwombaji wa Mtandaoni'
                    : 'Chagua Mteja'}
                </label>
                {recipientMode === 'online_applicant' ? (
                  <select
                    value={selectedApplicant?.id || ''}
                    onChange={(e) => setSelectedAppId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {pendingApps.length === 0 ? (
                      <option value="">Hakuna maombi yanayosubiri</option>
                    ) : (
                      pendingApps.map((app) => (
                        <option key={app.id} value={app.id}>
                          {app.fullName} ({app.phone}) · {formatTZS(app.requestedAmount)}
                        </option>
                      ))
                    )}
                  </select>
                ) : (
                  <select
                    value={selectedCustomer?.id || ''}
                    onChange={(e) => setSelectedId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName} ({c.phone})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Aina ya Ujumbe
                </label>
                <select
                  value={templateKind}
                  onChange={(e) =>
                    setTemplateKind(
                      e.target.value as
                        | 'tomorrow'
                        | 'processing'
                        | 'stage_update'
                        | 'reminder'
                        | 'balance'
                        | 'overdue'
                        | 'thanks',
                    )
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="processing">Taarifa: Mkopo Unashughulikiwa</option>
                  <option value="stage_update">Kumbusho la Hatua ya Mkopo</option>
                  <option value="tomorrow">Ukumbusho wa Kesho (Siku 1 Kabla)</option>
                  <option value="reminder">Ukumbusho wa Rejesho</option>
                  <option value="balance">Taarifa ya Salio Kamili</option>
                  <option value="overdue">Onyo la Kuchelewa &amp; Adhabu</option>
                  <option value="thanks">Shukrani Baada ya Kulipa</option>
                </select>
              </div>
            </div>

            {/* Live Paid vs Owed Banner */}
            {activeRecipient && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div>
                  <div className="text-slate-500">Namba ya Simu (TZ)</div>
                  <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                    {activeRecipient.phone}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 font-medium ${
                      activeRecipientCarrier ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {activeRecipientCarrier || 'Namba si ya Tanzania (+2556 / +2557)'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">
                    {activeRecipient.isRegisteredCustomer ? 'Jumla ya Mkopo' : 'Kiasi Alichoomba'}
                  </div>
                  <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                    {formatTZS(financialSnapshot.totalLoan)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Kiasi Alicholipa</div>
                  <div className="font-mono-num font-bold text-emerald-700 mt-0.5">
                    {formatTZS(financialSnapshot.totalPaid)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">
                    {activeRecipient.isRegisteredCustomer ? 'Kiasi Anachodaiwa' : 'Hali ya Ombi'}
                  </div>
                  <div className="font-mono-num font-bold text-red-700 mt-0.5">
                    {activeRecipient.isRegisteredCustomer
                      ? formatTZS(financialSnapshot.totalOwed)
                      : 'Inashughulikiwa'}
                  </div>
                </div>
              </div>
            )}

            {/* Quick Customer Email Editor for Email Reminders */}
            {selectedCustomer && (
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[220px]">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Barua Pepe ya Mteja (Email kwa Arifa za Ukumbusho)
                  </label>
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Mfano: mteja@gmail.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingEmail || emailInput.trim() === (selectedCustomer.email || '')}
                  onClick={() => void handleSaveCustomerEmail()}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap"
                >
                  {savingEmail ? 'Inahifadhi...' : 'Hifadhi Email'}
                </button>
                {emailSavedNotice && (
                  <span className="text-xs font-medium text-emerald-700 pb-2">
                    {emailSavedNotice}
                  </span>
                )}
                {emailError && (
                  <span className="text-xs font-medium text-red-700 pb-2">
                    {emailError}
                  </span>
                )}
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  Maudhui ya Ujumbe (Unaweza Kuhariri Kabla ya Kutuma)
                </label>
                <div className="flex items-center gap-3 text-xs font-mono-num text-slate-500">
                  <span>
                    {messageAnalysis.charsCount} herufi · SMS {messageAnalysis.segmentsCount} (
                    {messageAnalysis.encoding})
                  </span>
                  {messageAnalysis.encoding === 'UCS-2' && (
                    <button
                      type="button"
                      onClick={() => setMessageText((prev) => normalizeToGsm7(prev))}
                      className="inline-flex items-center gap-1 text-emerald-700 font-sans font-semibold hover:underline"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Safisha Herufi (GSM-7)</span>
                    </button>
                  )}
                </div>
              </div>
              <textarea
                rows={5}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={sendingSmsApi || !messageText.trim()}
                onClick={() => void handleSendSingleSmsApi()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                <Send className="w-4 h-4" />
                <span>{sendingSmsApi ? 'Inatuma SMS...' : 'Tuma SMS Moja kwa Moja (API)'}</span>
              </button>

              <a
                href={whatsappUrl}
                target={normalizedPhone ? '_blank' : undefined}
                rel={normalizedPhone ? 'noopener noreferrer' : undefined}
                onClick={(e) => {
                  if (!normalizedPhone) {
                    e.preventDefault();
                    setSmsError('Namba ya simu si sahihi kwa kutuma ujumbe.');
                    return;
                  }
                  setSmsError('');
                  void handleDispatchLog('whatsapp').catch((err) =>
                    setSmsError(formatFirestoreErrorForUser(err)),
                  );
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 whitespace-nowrap"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Tuma WhatsApp</span>
              </a>

              {mailtoUrl ? (
                <a
                  href={mailtoUrl}
                  onClick={() =>
                    void handleDispatchLog('email').catch((err) =>
                      setSmsError(formatFirestoreErrorForUser(err)),
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 whitespace-nowrap"
                >
                  <Mail className="w-4 h-4" />
                  <span>Tuma Email</span>
                </a>
              ) : null}

              <a
                href={smsUrl}
                onClick={(e) => {
                  if (!normalizedPhone) {
                    e.preventDefault();
                    setSmsError('Namba ya simu si sahihi kwa kutuma ujumbe.');
                    return;
                  }
                  setSmsError('');
                  void handleDispatchLog('sms').catch((err) =>
                    setSmsError(formatFirestoreErrorForUser(err)),
                  );
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Smartphone className="w-4 h-4" />
                <span>Fungua App ya SMS</span>
              </a>

              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Imenakiliwa!' : 'Nakili'}</span>
              </button>
            </div>
          </div>

          {/* Right Recent Message Logs */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-semibold text-slate-900 pb-3 border-b border-slate-200">
              Historia ya Arifa & Ujumbe Uliotumwa
            </h3>
            {messageLogs.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">
                Bado hakuna arifa au ujumbe uliorekodiwa. Ukituma kupitia Push, Email, WhatsApp au SMS kumbukumbu itaonekana hapa.
              </p>
            ) : (
              <div className="mt-3 space-y-3 max-h-[460px] overflow-y-auto">
                {messageLogs.slice(0, 20).map((log) => {
                  const cust = customers.find((c) => c.id === log.customerId);
                  return (
                    <div
                      key={log.id}
                      className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1"
                    >
                      <div className="flex justify-between font-semibold text-slate-900">
                        <span>{cust?.fullName || log.recipientPhone}</span>
                        <span className="uppercase text-emerald-700">{log.channel}</span>
                      </div>
                      <div className="text-slate-500">
                        {formatDateSW(log.sentDate)} · Alilipa {formatTZS(log.amountPaidSnapshot)} · Anadaiwa{' '}
                        {formatTZS(log.amountOwedSnapshot)}
                      </div>
                      <p className="text-slate-700 line-clamp-3">{log.messageBody}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bulk Regular SMS API Panel */}
      {customers.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-700" />
                <span>Tuma Meseji za Kawaida kwa Wateja Wengi (Bulk SMS API)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Wateja wenye namba halali za Tanzania (+255):{' '}
                <strong className="text-slate-800">
                  {validTzCustomerCount} / {customers.length}
                </strong>{' '}
                · Tumia <code className="font-mono-num text-slate-700">{'{JINA}'}</code> na{' '}
                <code className="font-mono-num text-slate-700">{'{SALIO}'}</code> kubinafsisha ujumbe.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => selectBulkGroup('all')}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Chagua Wote (+255: {validTzCustomerCount})
              </button>
              <button
                type="button"
                onClick={() => selectBulkGroup('active')}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Wenye Madeni
              </button>
              <button
                type="button"
                onClick={() => selectBulkGroup('overdue')}
                className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
              >
                Waliochelewa
              </button>
              <button
                type="button"
                onClick={() => selectBulkGroup('none')}
                className="px-3 py-1.5 text-xs font-medium text-slate-500 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Ondoa Wote
              </button>
            </div>
          </div>

          {bulkResultMsg && (
            <div className="px-6 py-2.5 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-800">
              {bulkResultMsg}
            </div>
          )}

          <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-700">
                  Ujumbe wa Kawaida kwa Waliochaguliwa ({bulkSelectedCustomerIds.size} wateja)
                </label>
                <div className="flex items-center gap-2 text-[11px] font-mono-num text-slate-500">
                  <span>
                    {bulkMsgAnalysis.charsCount} herufi · {bulkMsgAnalysis.segmentsCount}x{' '}
                    {bulkMsgAnalysis.encoding}
                  </span>
                  {bulkMsgAnalysis.encoding === 'UCS-2' && (
                    <button
                      type="button"
                      onClick={() => setBulkMessageTemplate((prev) => normalizeToGsm7(prev))}
                      className="text-emerald-700 font-sans font-semibold hover:underline"
                    >
                      Safisha (GSM-7)
                    </button>
                  )}
                </div>
              </div>
              <textarea
                rows={4}
                value={bulkMessageTemplate}
                onChange={(e) => setBulkMessageTemplate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="button"
                disabled={sendingBulkSms || bulkSelectedCustomerIds.size === 0 || !bulkMessageTemplate.trim()}
                onClick={() => void handleSendBulkCustomSms()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>
                  {sendingBulkSms
                    ? 'Inatuma SMS za Kundi...'
                    : `Tuma SMS kwa Wateja (${bulkSelectedCustomerIds.size})`}
                </span>
              </button>
            </div>

            <div className="lg:col-span-7 max-h-64 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
              {customers.map((c) => {
                const snap = customerSnapshots.get(c.id) || { paid: 0, owed: 0, hasActive: false, hasOverdue: false };
                const checked = bulkSelectedCustomerIds.has(c.id);
                const tzCarrier = detectTzNetworkLabel(c.phone);
                const hasValidTz = Boolean(tzCarrier);
                return (
                  <label
                    key={c.id}
                    className={`flex items-center justify-between gap-3 px-4 py-2.5 text-xs ${
                      hasValidTz ? 'hover:bg-slate-50 cursor-pointer' : 'bg-red-50/40 opacity-75 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        disabled={!hasValidTz}
                        checked={checked && hasValidTz}
                        onChange={() => toggleBulkCustomer(c.id)}
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 disabled:opacity-40"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{c.fullName}</div>
                        <div className="font-mono-num text-slate-500 flex flex-wrap items-center gap-1.5">
                          <span>{c.phone}</span>
                          <span
                            className={`text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded ${
                              hasValidTz
                                ? 'bg-slate-100 text-slate-700'
                                : 'bg-red-100 text-red-700'
                            }`}
                          >
                            {tzCarrier || 'Si namba ya TZ'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-num font-semibold text-slate-900">
                        {formatTZS(snap.owed)}
                      </div>
                      <div className={`text-[11px] ${snap.hasOverdue ? 'text-red-700 font-medium' : 'text-slate-400'}`}>
                        {snap.hasOverdue ? 'Amechelewa' : snap.hasActive ? 'Anaendelea' : 'Hana Deni'}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
