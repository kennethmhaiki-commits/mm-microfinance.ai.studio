import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  FileText,
  Inbox,
  LogOut,
  Mail,
  MailOpen,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  Save,
  Search,
  Send,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  CompanySettings,
  Customer,
  Loan,
  LoanApplication,
  MessageChannel,
} from '../types';
import {
  formatDateSW,
  formatTZS,
  getLoanPaidTotal,
  getLoanRemainingBalance,
  todayISO,
} from '../utils/finance';
import {
  clearWorkspaceAccessToken,
  getWorkspaceAccessToken,
  googleWorkspaceDisconnect,
  googleWorkspaceSignIn,
  initWorkspaceAuth,
} from '../services/googleWorkspaceAuth';
import { WorkspaceAuthExpiredError } from '../services/googleSlidesApi';
import {
  createGmailDraft,
  getGmailMessageDetail,
  getGmailProfile,
  GmailLabel,
  GmailMessageDetail,
  GmailMessageSummary,
  GmailProfile,
  listGmailLabels,
  listGmailMessages,
  modifyGmailMessageLabels,
  sendGmailMessage,
  trashGmailMessage,
} from '../services/gmailApi';

interface GmailViewProps {
  customers: Customer[];
  loans: Loan[];
  loanApplications: LoanApplication[];
  company: CompanySettings;
  onLogMessage: (payload: {
    customerId: string;
    channel: MessageChannel;
    recipientPhone: string;
    messageBody: string;
    amountPaidSnapshot: number;
    amountOwedSnapshot: number;
  }) => Promise<void>;
}

type PendingGmailAction =
  | {
      kind: 'send';
      to: string;
      subject: string;
      body: string;
      threadId?: string;
      inReplyTo?: string;
      matchedCustomer?: Customer;
    }
  | {
      kind: 'draft';
      to: string;
      subject: string;
      body: string;
    }
  | {
      kind: 'trash';
      messageId: string;
      subject: string;
      from: string;
    }
  | {
      kind: 'archive';
      messageId: string;
      subject: string;
    }
  | {
      kind: 'toggle_read';
      messageId: string;
      subject: string;
      markAsRead: boolean;
    }
  | {
      kind: 'toggle_star';
      messageId: string;
      subject: string;
      addStar: boolean;
    };

const QUICK_FOLDER_FILTERS = [
  { id: 'INBOX', label: 'Inbox' },
  { id: 'SENT', label: 'Zilizotumwa' },
  { id: 'DRAFT', label: 'Rasimu (Drafts)' },
  { id: 'STARRED', label: 'Zenye Nyota' },
  { id: 'UNREAD', label: 'Hazijasomwa' },
  { id: 'ALL', label: 'Barua Zote' },
];

export const GmailView: React.FC<GmailViewProps> = ({
  customers,
  loans,
  loanApplications,
  company,
  onLogMessage,
}) => {
  const [accessToken, setAccessToken] = useState<string | null>(() => getWorkspaceAccessToken());
  const [workspaceUser, setWorkspaceUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState<boolean>(() => !getWorkspaceAccessToken());
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [profile, setProfile] = useState<GmailProfile | null>(null);
  const [labels, setLabels] = useState<GmailLabel[]>([]);
  const [activeFolder, setActiveFolder] = useState<string>('INBOX');
  const [searchQuery, setSearchQuery] = useState('');
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [selectedMessage, setSelectedMessage] = useState<GmailMessageDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState<'read' | 'compose'>('read');

  // Compose state
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [replyThreadId, setReplyThreadId] = useState<string | undefined>(undefined);
  const [replyMessageIdHeader, setReplyMessageIdHeader] = useState<string | undefined>(undefined);

  const [pendingAction, setPendingAction] = useState<PendingGmailAction | null>(null);
  const [executingAction, setExecutingAction] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const customersWithEmail = useMemo(
    () => customers.filter((c) => Boolean(c.email && c.email.trim())),
    [customers],
  );

  const pendingAppsWithEmail = useMemo(
    () =>
      loanApplications.filter(
        (a) => a.status === 'pending' && Boolean(a.email && a.email.trim()),
      ),
    [loanApplications],
  );

  const handleAuthExpired = useCallback(() => {
    clearWorkspaceAccessToken();
    setAccessToken(null);
    setNeedsAuth(true);
    setErrorMsg('Muda wa kikao cha Gmail umeisha. Tafadhali ingia tena na Google.');
  }, []);

  const loadMailbox = useCallback(
    async (tokenOverride?: string, folderOverride?: string, queryOverride?: string) => {
      const tok = tokenOverride || accessToken;
      if (!tok) return;
      setLoadingMessages(true);
      setErrorMsg('');
      try {
        const folder = folderOverride ?? activeFolder;
        const q = queryOverride ?? searchQuery;
        const [prof, lbls, msgs] = await Promise.all([
          getGmailProfile(tok),
          listGmailLabels(tok),
          listGmailMessages(tok, { labelId: folder, q, maxResults: 20 }),
        ]);
        setProfile(prof);
        setLabels(lbls);
        setMessages(msgs);
      } catch (err) {
        if (err instanceof WorkspaceAuthExpiredError) {
          handleAuthExpired();
        } else {
          setErrorMsg(
            err instanceof Error ? err.message : 'Imeshindwa kupakia barua pepe za Gmail.',
          );
        }
      } finally {
        setLoadingMessages(false);
      }
    },
    [accessToken, activeFolder, searchQuery, handleAuthExpired],
  );

  useEffect(() => {
    const unsub = initWorkspaceAuth(
      (user, token) => {
        setWorkspaceUser(user);
        setAccessToken(token);
        setNeedsAuth(false);
      },
      () => {
        setAccessToken(null);
        setNeedsAuth(true);
      },
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (accessToken) {
      void loadMailbox(accessToken, activeFolder, searchQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setErrorMsg('');
    setNotice('');
    try {
      const { user, accessToken: freshToken } = await googleWorkspaceSignIn();
      setWorkspaceUser(user);
      setAccessToken(freshToken);
      setNeedsAuth(false);
      setNotice(`Gmail imeunganishwa kupitia ${user.email || 'akaunti yako ya Google'}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Imeshindwa kuingia kwa Google Workspace.',
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleDisconnect = async () => {
    await googleWorkspaceDisconnect();
    setAccessToken(null);
    setWorkspaceUser(null);
    setProfile(null);
    setLabels([]);
    setMessages([]);
    setSelectedMessage(null);
    setNeedsAuth(true);
    setNotice('Umetoka kwenye akaunti ya Gmail.');
  };

  const handleOpenMessage = async (msg: GmailMessageSummary) => {
    if (!accessToken) {
      setNeedsAuth(true);
      return;
    }
    setWorkspaceMode('read');
    setLoadingDetail(true);
    setErrorMsg('');
    try {
      const detail = await getGmailMessageDetail(accessToken, msg.id);
      setSelectedMessage(detail);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        handleAuthExpired();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Imeshindwa kufungua barua pepe.');
      }
    } finally {
      setLoadingDetail(false);
    }
  };

  const applyCustomerTemplate = (
    customerId: string,
    templateKind: 'reminder' | 'balance' | 'application',
  ) => {
    setSelectedCustomerId(customerId);
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) {
      const app = pendingAppsWithEmail.find((a) => a.id === customerId);
      if (app) {
        setComposeTo(app.email || '');
        setComposeSubject(`Hatua ya Ombi Lako la Mkopo - ${company.companyName}`);
        setComposeBody(
          `Habari ${app.fullName},\n\nTunakujulisha kuwa ombi lako la mkopo wa ${formatTZS(app.requestedAmount)} (${app.loanTypeName}) limepokelewa na linashughulikiwa katika ofisi yetu ya ${company.companyName} (${company.district}).\n\nKwa maelezo zaidi wasiliana nasi kupitia ${company.phone}.\n\nAsante,\n${company.companyName}`,
        );
      }
      return;
    }

    const custLoans = loans.filter((l) => l.customerId === cust.id);
    const totalPaid = custLoans.reduce((s, l) => s + getLoanPaidTotal(l), 0);
    const totalOwed = custLoans.reduce((s, l) => s + getLoanRemainingBalance(l), 0);
    const latestLoan = custLoans[0];
    const endDateStr = latestLoan ? formatDateSW(latestLoan.endDate) : '-';

    setComposeTo(cust.email || '');
    if (templateKind === 'balance') {
      setComposeSubject(`Taarifa ya Salio la Mkopo - ${company.companyName}`);
      setComposeBody(
        `Habari ${cust.fullName},\n\nHii ni taarifa rasmi ya salio lako la mkopo katika ${company.companyName}:\n- Kiasi Ulicholipa: ${formatTZS(totalPaid)}\n- Salio Linalodaiwa: ${formatTZS(totalOwed)}\n- Tarehe ya Mwisho wa Mkataba: ${endDateStr}\n\nKwa maswali yoyote wasiliana nasi kupitia simu ${company.phone}.\n\nAsante,\n${company.companyName}`,
      );
    } else {
      setComposeSubject(`Ukumbusho wa Rejesho la Mkopo - ${company.companyName}`);
      setComposeBody(
        `Habari ${cust.fullName},\n\nTunakukumbusha kuhusu rejesho lako la mkopo (${company.companyName}). Hadi sasa umeshalipa ${formatTZS(totalPaid)} na salio lililobaki ni ${formatTZS(totalOwed)} (Mwisho: ${endDateStr}).\n\nTafadhali kamilisha rejesho lako kwa wakati.\n\nSimu ya Ofisi: ${company.phone}\nAsante,\n${company.companyName}`,
      );
    }
  };

  const startNewCompose = () => {
    setWorkspaceMode('compose');
    setReplyThreadId(undefined);
    setReplyMessageIdHeader(undefined);
    setSelectedCustomerId('');
    setComposeTo('');
    setComposeSubject('');
    setComposeBody('');
  };

  const startReply = (detail: GmailMessageDetail) => {
    const emailMatch = detail.from.match(/<([^>]+)>/);
    const replyAddr = emailMatch ? emailMatch[1] : detail.from;
    const subj = detail.subject.toLowerCase().startsWith('re:')
      ? detail.subject
      : `Re: ${detail.subject}`;

    setWorkspaceMode('compose');
    setReplyThreadId(detail.threadId);
    setReplyMessageIdHeader(detail.messageIdHeader || undefined);
    setSelectedCustomerId('');
    setComposeTo(replyAddr.trim());
    setComposeSubject(subj);
    setComposeBody(`\n\n--- Ujumbe wa Awali (${detail.from}) ---\n${detail.bodyText.slice(0, 500)}`);
  };

  const requestSendEmailConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!composeTo.trim() || !composeBody.trim()) {
      setErrorMsg('Tafadhali jaza barua pepe ya mpokeaji na maudhui ya ujumbe.');
      return;
    }
    const matchedCustomer = customers.find(
      (c) => (c.email || '').trim().toLowerCase() === composeTo.trim().toLowerCase(),
    );
    setPendingAction({
      kind: 'send',
      to: composeTo.trim(),
      subject: composeSubject.trim() || `Taarifa kutoka ${company.companyName}`,
      body: composeBody.trim(),
      threadId: replyThreadId,
      inReplyTo: replyMessageIdHeader,
      matchedCustomer,
    });
  };

  const handleConfirmPendingAction = async () => {
    if (!pendingAction || !accessToken) return;
    setExecutingAction(true);
    setErrorMsg('');
    setNotice('');

    try {
      if (pendingAction.kind === 'send') {
        await sendGmailMessage(accessToken, {
          to: pendingAction.to,
          subject: pendingAction.subject,
          body: pendingAction.body,
          threadId: pendingAction.threadId,
          inReplyTo: pendingAction.inReplyTo,
        });

        if (pendingAction.matchedCustomer) {
          const custLoans = loans.filter((l) => l.customerId === pendingAction.matchedCustomer!.id);
          const paid = custLoans.reduce((s, l) => s + getLoanPaidTotal(l), 0);
          const owed = custLoans.reduce((s, l) => s + getLoanRemainingBalance(l), 0);
          await onLogMessage({
            customerId: pendingAction.matchedCustomer.id,
            channel: 'email',
            recipientPhone: pendingAction.to,
            messageBody: `[Gmail: ${pendingAction.subject}] ${pendingAction.body}`.slice(0, 1000),
            amountPaidSnapshot: paid,
            amountOwedSnapshot: owed,
          });
        }

        setNotice(`Barua pepe imetumwa kikamilifu kwenda ${pendingAction.to}.`);
        setWorkspaceMode('read');
        setComposeSubject('');
        setComposeBody('');
        setReplyThreadId(undefined);
        setReplyMessageIdHeader(undefined);
        await loadMailbox(accessToken, activeFolder, searchQuery);
      } else if (pendingAction.kind === 'draft') {
        await createGmailDraft(accessToken, {
          to: pendingAction.to,
          subject: pendingAction.subject,
          body: pendingAction.body,
        });
        setNotice(`Rasimu (Draft) ya kwenda ${pendingAction.to} imehifadhiwa kwenye Gmail.`);
        await loadMailbox(accessToken, activeFolder, searchQuery);
      } else if (pendingAction.kind === 'trash') {
        await trashGmailMessage(accessToken, pendingAction.messageId);
        setNotice(`Barua pepe "${pendingAction.subject}" imehamishiwa kwenye Trash ya Gmail.`);
        if (selectedMessage?.id === pendingAction.messageId) {
          setSelectedMessage(null);
        }
        await loadMailbox(accessToken, activeFolder, searchQuery);
      } else if (pendingAction.kind === 'archive') {
        await modifyGmailMessageLabels(accessToken, pendingAction.messageId, {
          removeLabelIds: ['INBOX'],
        });
        setNotice(`Barua pepe "${pendingAction.subject}" imehifadhiwa (Archived).`);
        if (selectedMessage?.id === pendingAction.messageId) {
          setSelectedMessage(null);
        }
        await loadMailbox(accessToken, activeFolder, searchQuery);
      } else if (pendingAction.kind === 'toggle_read') {
        await modifyGmailMessageLabels(
          accessToken,
          pendingAction.messageId,
          pendingAction.markAsRead
            ? { removeLabelIds: ['UNREAD'] }
            : { addLabelIds: ['UNREAD'] },
        );
        setNotice(
          pendingAction.markAsRead
            ? 'Barua pepe imewekwa alama kuwa imesomwa.'
            : 'Barua pepe imewekwa alama kuwa haijasomwa.',
        );
        if (selectedMessage?.id === pendingAction.messageId) {
          setSelectedMessage({
            ...selectedMessage,
            isUnread: !pendingAction.markAsRead,
          });
        }
        await loadMailbox(accessToken, activeFolder, searchQuery);
      } else if (pendingAction.kind === 'toggle_star') {
        await modifyGmailMessageLabels(
          accessToken,
          pendingAction.messageId,
          pendingAction.addStar
            ? { addLabelIds: ['STARRED'] }
            : { removeLabelIds: ['STARRED'] },
        );
        setNotice(
          pendingAction.addStar ? 'Nyota imeongezwa kwenye barua pepe.' : 'Nyota imeondolewa.',
        );
        if (selectedMessage?.id === pendingAction.messageId) {
          setSelectedMessage({
            ...selectedMessage,
            isStarred: pendingAction.addStar,
          });
        }
        await loadMailbox(accessToken, activeFolder, searchQuery);
      }

      setPendingAction(null);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        setPendingAction(null);
        handleAuthExpired();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Operesheni ya Gmail imeshindikana.');
      }
    } finally {
      setExecutingAction(false);
    }
  };

  const inboxUnreadCount = useMemo(() => {
    const inbox = labels.find((l) => l.id === 'INBOX');
    return inbox?.messagesUnread ?? 0;
  }, [labels]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Gmail — Barua Pepe za Wateja, Maombi &amp; Mikataba
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Soma barua pepe za wateja, tuma vikumbusho vya marejesho au taarifa za salio, na hifadhi rasimu moja kwa moja kupitia Gmail
          </p>
        </div>

        {!needsAuth && accessToken && (
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs text-slate-600">
              Imeunganishwa:{' '}
              <strong className="text-slate-900">
                {profile?.emailAddress || workspaceUser?.email || 'Gmail'}
              </strong>
              {inboxUnreadCount > 0 && (
                <span className="ml-1.5 font-mono-num text-emerald-700 font-semibold">
                  ({inboxUnreadCount} mpya)
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={startNewCompose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 whitespace-nowrap"
            >
              <PenSquare className="w-3.5 h-3.5" />
              <span>Andika Barua Pepe</span>
            </button>
            <button
              type="button"
              onClick={() => void loadMailbox()}
              disabled={loadingMessages}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingMessages ? 'animate-spin' : ''}`} />
              <span>Onyesha Upya</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDisconnect()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Ondoa Google</span>
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Auth Gate */}
      {needsAuth || !accessToken ? (
        <section className="bg-white border border-slate-200 rounded-xl p-8 max-w-xl mx-auto text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
            <Mail className="w-6 h-6 text-emerald-700" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Unganisha Akaunti Yako ya Gmail
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Ingia na Google ili usome ujumbe wa wateja katika Gmail, utume vikumbusho vya mikopo na risiti kwa barua pepe, na usimamie rasimu zako kwa ruhusa yako.
            </p>
          </div>

          <div className="flex justify-center pt-1">
            <button
              type="button"
              disabled={isLoggingIn}
              onClick={() => void handleGoogleLogin()}
              className="gsi-material-button inline-flex items-center gap-3 px-5 py-2.5 bg-white border border-slate-300 rounded-md shadow-xs hover:bg-slate-50 text-sm font-medium text-slate-800 disabled:opacity-60 cursor-pointer"
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper flex items-center gap-3">
                <div className="gsi-material-button-icon w-5 h-5 shrink-0">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="block w-5 h-5"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {isLoggingIn ? 'Inaunganisha...' : 'Sign in with Google'}
                </span>
                <span style={{ display: 'none' }}>Sign in with Google</span>
              </div>
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          {/* Folder Filters & Search Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_FOLDER_FILTERS.map((folder) => {
                const active = activeFolder === folder.id;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => {
                      setActiveFolder(folder.id);
                      void loadMailbox(accessToken, folder.id, searchQuery);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {folder.label}
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadMailbox(accessToken, activeFolder, searchQuery);
              }}
              className="flex items-center gap-2 w-full sm:w-auto"
            >
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tafuta jina, barua pepe, mada..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                Tafuta
              </button>
            </form>
          </div>

          {/* Main Split Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Message List */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[680px]">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Inbox className="w-4 h-4 text-slate-600" />
                  <span>Orodha ya Barua Pepe ({messages.length})</span>
                </span>
                <span className="text-[11px] font-mono-num text-slate-500">
                  {todayISO()}
                </span>
              </div>

              {loadingMessages ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Inapakia ujumbe kutoka Gmail...
                </div>
              ) : messages.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Hakuna barua pepe zilizopatikana kwenye kichupo hiki.
                </div>
              ) : (
                <div className="overflow-y-auto divide-y divide-slate-100">
                  {messages.map((msg) => {
                    const isSelected = selectedMessage?.id === msg.id && workspaceMode === 'read';
                    return (
                      <button
                        key={msg.id}
                        type="button"
                        onClick={() => void handleOpenMessage(msg)}
                        className={`w-full text-left px-4 py-3 transition-colors space-y-1 ${
                          isSelected
                            ? 'bg-emerald-50/80'
                            : msg.isUnread
                              ? 'bg-sky-50/40 hover:bg-slate-50'
                              : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs truncate ${
                              msg.isUnread ? 'font-bold text-slate-950' : 'font-medium text-slate-700'
                            }`}
                          >
                            {msg.from}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {msg.isStarred && <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />}
                            {msg.isUnread && (
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800 rounded">
                                Mpya
                              </span>
                            )}
                          </div>
                        </div>
                        <div
                          className={`text-xs truncate ${
                            msg.isUnread ? 'font-semibold text-slate-900' : 'text-slate-800'
                          }`}
                        >
                          {msg.subject}
                        </div>
                        <div className="text-[11px] text-slate-500 line-clamp-1">
                          {msg.snippet}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right Column: Reader or Composer */}
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              {workspaceMode === 'compose' ? (
                <form onSubmit={requestSendEmailConfirmation} className="p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <PenSquare className="w-4 h-4 text-emerald-700" />
                      <span>{replyThreadId ? 'Jibu Barua Pepe' : 'Andika Barua Pepe Mpya'}</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setWorkspaceMode('read')}
                      className="text-xs text-slate-500 hover:text-slate-800"
                    >
                      Rudi kwenye Inbox
                    </button>
                  </div>

                  {/* Quick Customer & Template Fill */}
                  {(customersWithEmail.length > 0 || pendingAppsWithEmail.length > 0) && (
                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                      <div className="text-xs font-semibold text-slate-800">
                        Jaza Haraka Taarifa za Mteja au Mwombaji
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={selectedCustomerId}
                          onChange={(e) => applyCustomerTemplate(e.target.value, 'reminder')}
                          className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        >
                          <option value="">-- Chagua Mteja / Mwombaji mwenye Email --</option>
                          {customersWithEmail.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.fullName} ({c.email})
                            </option>
                          ))}
                          {pendingAppsWithEmail.map((a) => (
                            <option key={a.id} value={a.id}>
                              [Ombi] {a.fullName} ({a.email})
                            </option>
                          ))}
                        </select>
                        {selectedCustomerId && customers.some((c) => c.id === selectedCustomerId) && (
                          <>
                            <button
                              type="button"
                              onClick={() => applyCustomerTemplate(selectedCustomerId, 'reminder')}
                              className="px-2.5 py-1.5 text-[11px] font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-100"
                            >
                              Kiolezo: Ukumbusho
                            </button>
                            <button
                              type="button"
                              onClick={() => applyCustomerTemplate(selectedCustomerId, 'balance')}
                              className="px-2.5 py-1.5 text-[11px] font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-100"
                            >
                              Kiolezo: Salio
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Kwenda (To Email)
                    </label>
                    <input
                      type="email"
                      required
                      value={composeTo}
                      onChange={(e) => setComposeTo(e.target.value)}
                      placeholder="mfano: mteja@gmail.com"
                      className="w-full px-3.5 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Kichwa cha Habari (Subject)
                    </label>
                    <input
                      type="text"
                      value={composeSubject}
                      onChange={(e) => setComposeSubject(e.target.value)}
                      placeholder={`Taarifa kutoka ${company.companyName}`}
                      className="w-full px-3.5 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Maudhui ya Ujumbe
                    </label>
                    <textarea
                      rows={8}
                      required
                      value={composeBody}
                      onChange={(e) => setComposeBody(e.target.value)}
                      placeholder="Andika barua pepe yako hapa..."
                      className="w-full px-3.5 py-2.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      disabled={!composeTo.trim() || !composeBody.trim()}
                      onClick={() =>
                        setPendingAction({
                          kind: 'draft',
                          to: composeTo.trim(),
                          subject: composeSubject.trim() || `Rasimu - ${company.companyName}`,
                          body: composeBody.trim(),
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Hifadhi Rasimu (Draft)</span>
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Tuma kupitia Gmail</span>
                    </button>
                  </div>
                </form>
              ) : loadingDetail ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Inafungua barua pepe...
                </div>
              ) : !selectedMessage ? (
                <div className="p-10 text-center space-y-3 my-auto">
                  <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-sm font-medium text-slate-700">
                    Chagua barua pepe upande wa kushoto ili kuisoma
                  </p>
                  <p className="text-xs text-slate-500">
                    Au bofya &ldquo;Andika Barua Pepe&rdquo; kutuma ujumbe mpya wa mkopo au taarifa ya salio kwa mteja kupitia Gmail.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col h-full">
                  <div className="px-6 py-4 border-b border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <h3 className="text-base font-bold text-slate-900">
                        {selectedMessage.subject}
                      </h3>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startReply(selectedMessage)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 whitespace-nowrap"
                        >
                          <Reply className="w-3.5 h-3.5" />
                          <span>Jibu</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAction({
                              kind: 'toggle_star',
                              messageId: selectedMessage.id,
                              subject: selectedMessage.subject,
                              addStar: !selectedMessage.isStarred,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              selectedMessage.isStarred
                                ? 'text-amber-500 fill-amber-400'
                                : 'text-slate-500'
                            }`}
                          />
                          <span>{selectedMessage.isStarred ? 'Ondoa Nyota' : 'Weka Nyota'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAction({
                              kind: 'toggle_read',
                              messageId: selectedMessage.id,
                              subject: selectedMessage.subject,
                              markAsRead: selectedMessage.isUnread,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                        >
                          <MailOpen className="w-3.5 h-3.5" />
                          <span>{selectedMessage.isUnread ? 'Imesomwa' : 'Haijasomwa'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAction({
                              kind: 'archive',
                              messageId: selectedMessage.id,
                              subject: selectedMessage.subject,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          <span>Hifadhi</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAction({
                              kind: 'trash',
                              messageId: selectedMessage.id,
                              subject: selectedMessage.subject,
                              from: selectedMessage.from,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Futa</span>
                        </button>
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 space-y-0.5">
                      <div>
                        <span className="text-slate-400">Kutoka: </span>
                        <span className="font-semibold text-slate-800">{selectedMessage.from}</span>
                      </div>
                      {selectedMessage.to && (
                        <div>
                          <span className="text-slate-400">Kwenda: </span>
                          <span>{selectedMessage.to}</span>
                        </div>
                      )}
                      {selectedMessage.date && (
                        <div>
                          <span className="text-slate-400">Tarehe: </span>
                          <span>{selectedMessage.date}</span>
                        </div>
                      )}
                    </div>

                    {selectedMessage.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {selectedMessage.attachments.map((att, idx) => (
                          <span
                            key={`${att.filename}_${idx}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 border border-slate-200 rounded-md text-[11px] text-slate-700"
                          >
                            <Paperclip className="w-3 h-3 text-slate-500" />
                            <span>{att.filename}</span>
                            {att.size > 0 && (
                              <span className="text-slate-400 font-mono-num">
                                ({Math.max(1, Math.round(att.size / 1024))} KB)
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-6 overflow-y-auto flex-1">
                    <div className="text-xs sm:text-sm text-slate-800 whitespace-pre-wrap leading-relaxed font-sans break-words">
                      {selectedMessage.bodyText}
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Mandatory User Confirmation Dialog for Gmail Mutations */}
      {pendingAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    pendingAction.kind === 'trash'
                      ? 'bg-red-50 text-red-700'
                      : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    {pendingAction.kind === 'send'
                      ? 'Thibitisha Kutuma Barua Pepe'
                      : pendingAction.kind === 'draft'
                        ? 'Thibitisha Kuhifadhi Rasimu'
                        : pendingAction.kind === 'trash'
                          ? 'Thibitisha Kufuta Barua Pepe'
                          : pendingAction.kind === 'archive'
                            ? 'Thibitisha Kuhifadhi (Archive)'
                            : 'Thibitisha Kubadilisha Hali ya Barua Pepe'}
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Hatua hii itafanyika moja kwa moja kwenye akaunti yako ya Gmail.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                disabled={executingAction}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
              {pendingAction.kind === 'send' && (
                <>
                  <div>
                    <strong>Mpokeaji:</strong> {pendingAction.to}
                  </div>
                  <div>
                    <strong>Mada:</strong> {pendingAction.subject}
                  </div>
                  <div className="line-clamp-3 text-slate-600 pt-1">
                    {pendingAction.body}
                  </div>
                </>
              )}
              {pendingAction.kind === 'draft' && (
                <>
                  <div>
                    <strong>Mpokeaji:</strong> {pendingAction.to}
                  </div>
                  <div>
                    <strong>Mada ya Rasimu:</strong> {pendingAction.subject}
                  </div>
                </>
              )}
              {pendingAction.kind === 'trash' && (
                <>
                  <div>
                    Je, una uhakika unataka kuhamishia barua pepe hii kwenye{' '}
                    <strong>Trash</strong> ya Gmail?
                  </div>
                  <div className="pt-1">
                    <strong>Mada:</strong> {pendingAction.subject}
                  </div>
                  <div>
                    <strong>Kutoka:</strong> {pendingAction.from}
                  </div>
                </>
              )}
              {pendingAction.kind === 'archive' && (
                <div>
                  Je, una uhakika unataka kuhifadhi (kuondoa kwenye Inbox){' '}
                  <strong>&ldquo;{pendingAction.subject}&rdquo;</strong>?
                </div>
              )}
              {pendingAction.kind === 'toggle_read' && (
                <div>
                  Je, ungependa kuweka barua pepe{' '}
                  <strong>&ldquo;{pendingAction.subject}&rdquo;</strong> kuwa{' '}
                  <strong>{pendingAction.markAsRead ? 'imesomwa' : 'haijasomwa'}</strong>?
                </div>
              )}
              {pendingAction.kind === 'toggle_star' && (
                <div>
                  Je, ungependa{' '}
                  <strong>{pendingAction.addStar ? 'kuweka nyota' : 'kuondoa nyota'}</strong> kwenye{' '}
                  <strong>&ldquo;{pendingAction.subject}&rdquo;</strong>?
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={executingAction}
                onClick={() => setPendingAction(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Ghairi
              </button>
              <button
                type="button"
                disabled={executingAction}
                onClick={() => void handleConfirmPendingAction()}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-60 ${
                  pendingAction.kind === 'trash'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {executingAction ? 'Inatekeleza...' : 'Thibitisha'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
