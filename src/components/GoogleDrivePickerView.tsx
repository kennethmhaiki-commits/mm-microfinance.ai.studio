import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  ExternalLink,
  FileCheck2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  IdCard,
  LogOut,
  Presentation,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { ApplicantIdType, Customer } from '../types';
import { processIdAttachmentFile } from '../utils/idAttachment';
import {
  clearWorkspaceAccessToken,
  getWorkspaceAccessToken,
  googleWorkspaceDisconnect,
  googleWorkspaceSignIn,
  initWorkspaceAuth,
} from '../services/googleWorkspaceAuth';
import { WorkspaceAuthExpiredError } from '../services/googleSlidesApi';
import {
  downloadDriveFileAsBrowserFile,
  DriveFileMetadata,
  formatDriveFileSize,
  getDriveFileMetadata,
  getFriendlyDriveTypeLabel,
  openGooglePicker,
  PickedDriveFile,
  PickerFilterMode,
  renameOrUpdateDriveFileMetadata,
  trashDriveFile,
} from '../services/googlePickerApi';

interface GoogleDrivePickerViewProps {
  customers: Customer[];
  onAttachIdToCustomer: (updatedCustomer: Customer) => Promise<void>;
  onOpenForms?: () => void;
  onOpenSlides?: () => void;
}

type PendingDriveMutation =
  | {
      kind: 'rename';
      fileId: string;
      currentName: string;
      nextName: string;
      nextDescription: string;
    }
  | {
      kind: 'trash';
      fileId: string;
      fileName: string;
    };

const FILTER_OPTIONS: Array<{ id: PickerFilterMode; label: string; hint: string }> = [
  { id: 'all', label: 'Faili Zote za Drive', hint: 'Nyaraka, PDF, picha, fomu na majedwali' },
  { id: 'images_pdf', label: 'Picha & PDF (Vitambulisho)', hint: 'JPG, PNG, WEBP au PDF za wateja' },
  { id: 'documents', label: 'Google Docs', hint: 'Mikataba na nyaraka za maandishi' },
  { id: 'spreadsheets', label: 'Google Sheets', hint: 'Majedwali ya fedha na taarifa' },
  { id: 'presentations', label: 'Google Slides', hint: 'Ripoti za mawasilisho' },
  { id: 'forms', label: 'Google Forms', hint: 'Fomu za maombi ya mikopo' },
  { id: 'folders', label: 'Folda za Drive', hint: 'Chagua folda mahususi' },
];

export const GoogleDrivePickerView: React.FC<GoogleDrivePickerViewProps> = ({
  customers,
  onAttachIdToCustomer,
  onOpenForms,
  onOpenSlides,
}) => {
  const [accessToken, setAccessToken] = useState<string | null>(() => getWorkspaceAccessToken());
  const [workspaceUser, setWorkspaceUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState<boolean>(() => !getWorkspaceAccessToken());
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [filterMode, setFilterMode] = useState<PickerFilterMode>('all');
  const [multiSelect, setMultiSelect] = useState(true);
  const [openingPicker, setOpeningPicker] = useState(false);

  const [pickedFiles, setPickedFiles] = useState<PickedDriveFile[]>([]);
  const [metadataMap, setMetadataMap] = useState<Record<string, DriveFileMetadata>>({});
  const [busyFileId, setBusyFileId] = useState<string | null>(null);

  // Rename draft modal
  const [renameDraft, setRenameDraft] = useState<{
    fileId: string;
    currentName: string;
    nextName: string;
    nextDescription: string;
  } | null>(null);

  // Mandatory confirmation dialog for Drive mutations
  const [pendingMutation, setPendingMutation] = useState<PendingDriveMutation | null>(null);
  const [executingMutation, setExecutingMutation] = useState(false);

  // Attach Drive file to Customer ID modal
  const [attachSourceFile, setAttachSourceFile] = useState<PickedDriveFile | null>(null);
  const [attachCustomerId, setAttachCustomerId] = useState('');
  const [attachIdType, setAttachIdType] = useState<ApplicantIdType>('nida');
  const [attachIdNumber, setAttachIdNumber] = useState('');
  const [attachingToCustomer, setAttachingToCustomer] = useState(false);

  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const sortedCustomers = useMemo(
    () => [...customers].sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [customers],
  );

  const handleAuthExpired = useCallback(() => {
    clearWorkspaceAccessToken();
    setAccessToken(null);
    setNeedsAuth(true);
    setErrorMsg('Muda wa kikao cha Google Drive umeisha. Tafadhali ingia tena na Google.');
  }, []);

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

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setErrorMsg('');
    setNotice('');
    try {
      const { user, accessToken: freshToken } = await googleWorkspaceSignIn();
      setWorkspaceUser(user);
      setAccessToken(freshToken);
      setNeedsAuth(false);
      setNotice(
        `Umeunganishwa na Google Picker kupitia ${user.email || 'akaunti yako ya Google'}.`,
      );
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
    setNeedsAuth(true);
    setPickedFiles([]);
    setMetadataMap({});
    setNotice('Umetoka kwenye akaunti ya Google Drive & Picker.');
  };

  const refreshMetadataForFile = async (fileId: string, tokenOverride?: string) => {
    const tok = tokenOverride || accessToken;
    if (!tok) return;
    setBusyFileId(fileId);
    try {
      const meta = await getDriveFileMetadata(tok, fileId);
      setMetadataMap((prev) => ({ ...prev, [fileId]: meta }));
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        handleAuthExpired();
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Imeshindwa kusoma taarifa za faili.',
        );
      }
    } finally {
      setBusyFileId(null);
    }
  };

  const handleOpenPicker = async () => {
    if (!accessToken) {
      setNeedsAuth(true);
      return;
    }
    setOpeningPicker(true);
    setErrorMsg('');
    setNotice('');
    try {
      const selected = await openGooglePicker({
        accessToken,
        filterMode,
        multiSelect,
        title: `Chagua Faili kwa ajili ya MM-MICROFINANCE`,
      });
      if (selected.length === 0) {
        return;
      }

      setPickedFiles((prev) => {
        const byId = new Map<string, PickedDriveFile>();
        for (const item of selected) byId.set(item.id, item);
        for (const old of prev) {
          if (!byId.has(old.id)) byId.set(old.id, old);
        }
        return Array.from(byId.values());
      });

      setNotice(
        selected.length === 1
          ? `Faili "${selected[0].name}" limechaguliwa kutoka Google Drive.`
          : `Faili ${selected.length} zimechaguliwa kutoka Google Drive.`,
      );

      // Fetch rich Drive metadata for picked files (respecting quota by fetching once)
      const results = await Promise.allSettled(
        selected.map((f) => getDriveFileMetadata(accessToken, f.id)),
      );
      const nextMeta: Record<string, DriveFileMetadata> = {};
      for (const res of results) {
        if (res.status === 'fulfilled') {
          nextMeta[res.value.id] = res.value;
        } else if (res.reason instanceof WorkspaceAuthExpiredError) {
          handleAuthExpired();
          return;
        }
      }
      if (Object.keys(nextMeta).length > 0) {
        setMetadataMap((prev) => ({ ...prev, ...nextMeta }));
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        handleAuthExpired();
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Imeshindwa kufungua Google Picker.',
        );
      }
    } finally {
      setOpeningPicker(false);
    }
  };

  const handleDownloadFile = async (file: PickedDriveFile) => {
    if (!accessToken) {
      setNeedsAuth(true);
      return;
    }
    setBusyFileId(file.id);
    setErrorMsg('');
    try {
      const browserFile = await downloadDriveFileAsBrowserFile(accessToken, file);
      const url = URL.createObjectURL(browserFile);
      const a = document.createElement('a');
      a.href = url;
      a.download = browserFile.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`Faili "${browserFile.name}" limepakuliwa.`);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        handleAuthExpired();
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Imeshindwa kupakua faili kutoka Drive.',
        );
      }
    } finally {
      setBusyFileId(null);
    }
  };

  const handleConfirmAttachToCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !attachSourceFile || !attachCustomerId) return;
    const customer = customers.find((c) => c.id === attachCustomerId);
    if (!customer) return;

    setAttachingToCustomer(true);
    setErrorMsg('');
    try {
      const browserFile = await downloadDriveFileAsBrowserFile(accessToken, attachSourceFile);
      const processed = await processIdAttachmentFile(browserFile);
      const updatedCustomer: Customer = {
        ...customer,
        idType: attachIdType || customer.idType || 'nida',
        idNumber: attachIdNumber.trim() || customer.idNumber || '',
        idAttachmentName: processed.fileName,
        idAttachmentDataUrl: processed.dataUrl,
      };
      await onAttachIdToCustomer(updatedCustomer);
      setNotice(
        `Faili "${processed.fileName}" kutoka Google Drive limeambatanishwa kama kitambulisho cha "${customer.fullName}".`,
      );
      setAttachSourceFile(null);
      setAttachCustomerId('');
      setAttachIdNumber('');
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        setAttachSourceFile(null);
        handleAuthExpired();
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Imeshindwa kuambatanisha faili kwa mteja.',
        );
      }
    } finally {
      setAttachingToCustomer(false);
    }
  };

  const handleExecutePendingMutation = async () => {
    if (!pendingMutation || !accessToken) return;
    setExecutingMutation(true);
    setErrorMsg('');
    setNotice('');
    try {
      if (pendingMutation.kind === 'rename') {
        const updatedMeta = await renameOrUpdateDriveFileMetadata(
          accessToken,
          pendingMutation.fileId,
          {
            name: pendingMutation.nextName,
            description: pendingMutation.nextDescription,
          },
        );
        setMetadataMap((prev) => ({ ...prev, [pendingMutation.fileId]: updatedMeta }));
        setPickedFiles((prev) =>
          prev.map((f) =>
            f.id === pendingMutation.fileId
              ? {
                  ...f,
                  name: updatedMeta.name || pendingMutation.nextName,
                  description: updatedMeta.description,
                }
              : f,
          ),
        );
        setNotice(`Jina la faili limebadilishwa kuwa "${updatedMeta.name}".`);
      } else if (pendingMutation.kind === 'trash') {
        await trashDriveFile(accessToken, pendingMutation.fileId);
        setPickedFiles((prev) => prev.filter((f) => f.id !== pendingMutation.fileId));
        setNotice(`Faili "${pendingMutation.fileName}" limehamishiwa kwenye Trash ya Google Drive.`);
      }
      setPendingMutation(null);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        setPendingMutation(null);
        handleAuthExpired();
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Hatua kwenye Google Drive imeshindikana.',
        );
      }
    } finally {
      setExecutingMutation(false);
    }
  };

  const renderFileIcon = (mimeType: string) => {
    if (mimeType === 'application/vnd.google-apps.folder') {
      return <Folder className="w-5 h-5 text-amber-600" />;
    }
    if (mimeType === 'application/vnd.google-apps.spreadsheet') {
      return <FileSpreadsheet className="w-5 h-5 text-emerald-700" />;
    }
    if (mimeType === 'application/vnd.google-apps.presentation') {
      return <Presentation className="w-5 h-5 text-amber-600" />;
    }
    if (mimeType === 'application/vnd.google-apps.form') {
      return <ClipboardList className="w-5 h-5 text-purple-700" />;
    }
    if (mimeType.startsWith('image/')) {
      return <FileImage className="w-5 h-5 text-sky-700" />;
    }
    return <FileText className="w-5 h-5 text-slate-700" />;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Google Picker &amp; Nyaraka za Google Drive
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Chagua faili, picha za vitambulisho, mikataba (PDF/Docs), Google Forms, au ripoti moja kwa moja kutoka Google Drive yako
          </p>
        </div>

        {!needsAuth && accessToken && (
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs text-slate-600">
              Imeunganishwa:{' '}
              <strong className="text-slate-900">{workspaceUser?.email || 'Google'}</strong>
            </span>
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

      {/* Google Sign-In Gate */}
      {needsAuth || !accessToken ? (
        <section className="bg-white border border-slate-200 rounded-xl p-8 max-w-xl mx-auto text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
            <FolderOpen className="w-6 h-6 text-emerald-700" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Unganisha Akaunti ya Google Drive &amp; Picker
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Ingia na akaunti yako ya Google ili kufungua dirisha la Google Picker, kuchagua faili au picha za vitambulisho kutoka Drive, kupakua nyaraka, au kuziambatanisha kwa wateja.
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
                <span className="gsi-material-button-contents">Sign in with Google</span>
                <span style={{ display: 'none' }}>Sign in with Google</span>
              </div>
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Picker Launcher Card */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Fungua Google Picker Kuchagua Faili za Drive
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chagua aina ya faili unayotaka kuona kwenye Google Picker kisha ubonyeze kitufe hapa chini.
                </p>
              </div>
              <button
                type="button"
                disabled={openingPicker}
                onClick={() => void handleOpenPicker()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm disabled:opacity-60 cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" />
                <span>{openingPicker ? 'Inafungua Picker...' : 'Fungua Google Picker'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {FILTER_OPTIONS.map((opt) => {
                const active = filterMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFilterMode(opt.id)}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      active
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-xs font-semibold">{opt.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{opt.hint}</div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={multiSelect}
                  onChange={(e) => setMultiSelect(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                <span>Ruhusu kuchagua faili nyingi kwa wakati mmoja (Multi-select)</span>
              </label>

              {pickedFiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPickedFiles([])}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Safisha Orodha ({pickedFiles.length})
                </button>
              )}
            </div>
          </section>

          {/* Picked Files Workspace */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Faili Zilizochaguliwa ({pickedFiles.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pakua, kagua taarifa, ambatanisha kama kitambulisho cha mteja, au hariri faili ulizochagua
                </p>
              </div>
            </div>

            {pickedFiles.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <FileCheck2 className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-medium text-slate-700">
                  Bado hujachagua faili lolote kupitia Google Picker.
                </p>
                <p className="text-xs text-slate-500">
                  Bonyeza kitufe cha <strong>Fungua Google Picker</strong> hapo juu ili kuchagua picha za vitambulisho, PDF, Google Docs, au fomu za Google Drive.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {pickedFiles.map((file) => {
                  const meta = metadataMap[file.id];
                  const displayName = meta?.name || file.name;
                  const displayMime = meta?.mimeType || file.mimeType;
                  const displayUrl = meta?.webViewLink || file.url;
                  const displaySize = formatDriveFileSize(meta?.size ?? file.sizeBytes);
                  const isFolder = displayMime === 'application/vnd.google-apps.folder';
                  const isAttachableId =
                    displayMime.startsWith('image/') ||
                    displayMime === 'application/pdf' ||
                    displayMime === 'application/vnd.google-apps.document';
                  const isBusy = busyFileId === file.id;

                  return (
                    <div
                      key={file.id}
                      className="p-4 sm:px-6 flex flex-wrap items-start justify-between gap-4 hover:bg-slate-50/70"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                          {renderFileIcon(displayMime)}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 break-words">
                              {displayName}
                            </span>
                            <span className="px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700 rounded">
                              {getFriendlyDriveTypeLabel(displayMime)}
                            </span>
                            {displaySize !== '-' && (
                              <span className="text-[11px] font-mono-num text-slate-500">
                                {displaySize}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono-num break-all">
                            ID: {file.id}
                            {meta?.modifiedTime
                              ? ` · Ilirekebishwa: ${new Date(meta.modifiedTime).toLocaleDateString('sw-TZ')}`
                              : ''}
                          </div>
                          {(meta?.description || file.description) && (
                            <p className="text-xs text-slate-600">
                              {meta?.description || file.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <a
                          href={displayUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Fungua Drive</span>
                        </a>

                        {!isFolder && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDownloadFile(file)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Pakua</span>
                          </button>
                        )}

                        {isAttachableId && customers.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setAttachSourceFile(file);
                              setAttachCustomerId(sortedCustomers[0]?.id || '');
                              setAttachIdType('nida');
                              setAttachIdNumber('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                          >
                            <IdCard className="w-3.5 h-3.5" />
                            <span>Ambatanisha kwa Mteja</span>
                          </button>
                        )}

                        {displayMime === 'application/vnd.google-apps.form' && onOpenForms && (
                          <button
                            type="button"
                            onClick={onOpenForms}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-purple-800 bg-purple-50 border border-purple-200 rounded-lg hover:bg-purple-100"
                          >
                            <ClipboardList className="w-3.5 h-3.5" />
                            <span>Fungua Forms</span>
                          </button>
                        )}

                        {displayMime === 'application/vnd.google-apps.presentation' && onOpenSlides && (
                          <button
                            type="button"
                            onClick={onOpenSlides}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
                          >
                            <Presentation className="w-3.5 h-3.5" />
                            <span>Fungua Slides</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void refreshMetadataForFile(file.id)}
                          title="Sasisha taarifa kutoka Google Drive"
                          className="p-1.5 text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setRenameDraft({
                              fileId: file.id,
                              currentName: displayName,
                              nextName: displayName,
                              nextDescription: meta?.description || file.description || '',
                            })
                          }
                          title="Badilisha jina au maelezo kwenye Google Drive"
                          className="p-1.5 text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setPendingMutation({
                              kind: 'trash',
                              fileId: file.id,
                              fileName: displayName,
                            })
                          }
                          title="Hamishia faili kwenye Trash ya Google Drive"
                          className="p-1.5 text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Attach Picked Drive File as Customer ID Modal */}
      {attachSourceFile && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmAttachToCustomer}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full overflow-hidden shadow-xl"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <IdCard className="w-5 h-5 text-emerald-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Ambatanisha Faili kwa Mteja
                </h3>
              </div>
              <button
                type="button"
                disabled={attachingToCustomer}
                onClick={() => setAttachSourceFile(null)}
                className="p-1 text-slate-500 hover:text-slate-800 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-500">Faili la Google Drive:</div>
                <div className="font-semibold text-slate-900 mt-0.5 break-words">
                  {attachSourceFile.name}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Chagua Mteja *
                </label>
                <select
                  required
                  value={attachCustomerId}
                  onChange={(e) => setAttachCustomerId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {sortedCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.phone})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Aina ya Kitambulisho
                  </label>
                  <select
                    value={attachIdType}
                    onChange={(e) => setAttachIdType(e.target.value as ApplicantIdType)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="nida">NIDA</option>
                    <option value="employee">Mfanyakazi</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Namba (Hiari)
                  </label>
                  <input
                    type="text"
                    value={attachIdNumber}
                    onChange={(e) => setAttachIdNumber(e.target.value)}
                    placeholder="Namba ya NIDA / Kazi"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={attachingToCustomer}
                  onClick={() => setAttachSourceFile(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Ghairi
                </button>
                <button
                  type="submit"
                  disabled={attachingToCustomer}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60"
                >
                  {attachingToCustomer ? 'Inapakua & Kuhifadhi...' : 'Hifadhi Kitambulisho'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Rename Draft Input Modal (proceeds to Confirmation Dialog) */}
      {renameDraft && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!renameDraft.nextName.trim()) return;
              setPendingMutation({
                kind: 'rename',
                fileId: renameDraft.fileId,
                currentName: renameDraft.currentName,
                nextName: renameDraft.nextName.trim(),
                nextDescription: renameDraft.nextDescription.trim(),
              });
              setRenameDraft(null);
            }}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full overflow-hidden shadow-xl"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">
                Badilisha Taarifa za Faili (Google Drive)
              </h3>
              <button
                type="button"
                onClick={() => setRenameDraft(null)}
                className="p-1 text-slate-500 hover:text-slate-800 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Jina Jipya la Faili *
                </label>
                <input
                  type="text"
                  required
                  value={renameDraft.nextName}
                  onChange={(e) =>
                    setRenameDraft((prev) =>
                      prev ? { ...prev, nextName: e.target.value } : null,
                    )
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Maelezo ya Faili (Hiari)
                </label>
                <textarea
                  rows={2}
                  value={renameDraft.nextDescription}
                  onChange={(e) =>
                    setRenameDraft((prev) =>
                      prev ? { ...prev, nextDescription: e.target.value } : null,
                    )
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRenameDraft(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Ghairi
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  Endelea Kwenye Uthibitisho
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Explicit Confirmation Dialog for Drive Mutations */}
      {pendingMutation && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-amber-50/70">
              <div className="flex items-center gap-2 text-amber-900">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-bold">Thibitisha Mabadiliko ya Google Drive</h3>
              </div>
              <button
                type="button"
                disabled={executingMutation}
                onClick={() => setPendingMutation(null)}
                className="p-1 text-slate-500 hover:text-slate-800 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {pendingMutation.kind === 'rename' ? (
                <p className="text-slate-700 leading-relaxed">
                  Je, una uhakika unataka kubadilisha jina la faili{' '}
                  <strong>&ldquo;{pendingMutation.currentName}&rdquo;</strong> kwenye Google Drive kuwa{' '}
                  <strong>&ldquo;{pendingMutation.nextName}&rdquo;</strong>?
                </p>
              ) : (
                <p className="text-slate-700 leading-relaxed">
                  Je, una uhakika unataka kuhamishia faili{' '}
                  <strong>&ldquo;{pendingMutation.fileName}&rdquo;</strong> kwenye Trash ya Google Drive?
                </p>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={executingMutation}
                  onClick={() => setPendingMutation(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50"
                >
                  Ghairi
                </button>
                <button
                  type="button"
                  disabled={executingMutation}
                  onClick={() => void handleExecutePendingMutation()}
                  className={`px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-60 ${
                    pendingMutation.kind === 'trash'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {executingMutation
                    ? 'Inatekeleza...'
                    : pendingMutation.kind === 'trash'
                      ? 'Ndio, Hamishia Trash'
                      : 'Ndio, Hifadhi Mabadiliko'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
