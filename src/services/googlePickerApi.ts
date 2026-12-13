import { WorkspaceAuthExpiredError } from './googleSlidesApi';

const GAPI_SCRIPT_SRC = 'https://apis.google.com/js/api.js';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';

export type PickerFilterMode =
  | 'all'
  | 'documents'
  | 'spreadsheets'
  | 'presentations'
  | 'forms'
  | 'images_pdf'
  | 'folders';

export interface PickedDriveFile {
  id: string;
  name: string;
  mimeType: string;
  url: string;
  iconUrl?: string;
  sizeBytes?: number;
  lastEditedUtc?: number;
  description?: string;
  serviceId?: string;
  pickedAt: string;
}

export interface DriveFileMetadata {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  webViewLink?: string;
  iconLink?: string;
  modifiedTime?: string;
  description?: string;
  owners?: { displayName?: string; emailAddress?: string }[];
}

interface GooglePickerBuilderInstance {
  addView: (view: unknown) => GooglePickerBuilderInstance;
  enableFeature: (feature: unknown) => GooglePickerBuilderInstance;
  setOAuthToken: (token: string) => GooglePickerBuilderInstance;
  setCallback: (cb: (data: GooglePickerCallbackData) => void) => GooglePickerBuilderInstance;
  setOrigin: (origin: string) => GooglePickerBuilderInstance;
  setTitle: (title: string) => GooglePickerBuilderInstance;
  build: () => { setVisible: (visible: boolean) => void };
}

interface GooglePickerDocsViewInstance {
  setMimeTypes: (mimeTypes: string) => GooglePickerDocsViewInstance;
  setIncludeFolders: (include: boolean) => GooglePickerDocsViewInstance;
  setSelectFolderEnabled: (enabled: boolean) => GooglePickerDocsViewInstance;
}

interface GooglePickerCallbackData {
  action: string;
  docs?: Array<{
    id?: string;
    name?: string;
    mimeType?: string;
    url?: string;
    iconUrl?: string;
    sizeBytes?: number;
    lastEditedUtc?: number;
    description?: string;
    serviceId?: string;
  }>;
}

interface GooglePickerNamespace {
  PickerBuilder: new () => GooglePickerBuilderInstance;
  DocsView: new (viewId?: unknown) => GooglePickerDocsViewInstance;
  ViewId: {
    DOCS: unknown;
    DOCUMENTS: unknown;
    SPREADSHEETS: unknown;
    PRESENTATIONS: unknown;
    FORMS: unknown;
    DOCS_IMAGES_AND_VIDEOS: unknown;
    FOLDERS: unknown;
  };
  Feature: {
    MULTISELECT_ENABLED: unknown;
    NAV_HIDDEN: unknown;
  };
  Action: {
    PICKED: string;
    CANCEL: string;
  };
}

declare global {
  interface Window {
    gapi?: {
      load: (
        api: string,
        options:
          | (() => void)
          | {
              callback: () => void;
              onerror?: () => void;
              timeout?: number;
              ontimeout?: () => void;
            },
      ) => void;
    };
    google?: {
      picker?: GooglePickerNamespace;
    };
  }
}

let pickerLoaderPromise: Promise<GooglePickerNamespace> | null = null;

export function loadGooglePickerApi(): Promise<GooglePickerNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Picker inafanya kazi kwenye kivinjari pekee.'));
  }
  if (window.google?.picker) {
    return Promise.resolve(window.google.picker);
  }
  if (pickerLoaderPromise) {
    return pickerLoaderPromise;
  }

  pickerLoaderPromise = new Promise<GooglePickerNamespace>((resolve, reject) => {
    const initGapiPicker = () => {
      if (!window.gapi?.load) {
        pickerLoaderPromise = null;
        reject(new Error('Maktaba ya Google API (gapi) haijakamilika kupakia.'));
        return;
      }
      window.gapi.load('picker', {
        callback: () => {
          if (window.google?.picker) {
            resolve(window.google.picker);
          } else {
            pickerLoaderPromise = null;
            reject(new Error('Google Picker haikuweza kuanzishwa.'));
          }
        },
        onerror: () => {
          pickerLoaderPromise = null;
          reject(new Error('Imeshindwa kupakia moduli ya Google Picker.'));
        },
        timeout: 15000,
        ontimeout: () => {
          pickerLoaderPromise = null;
          reject(new Error('Muda wa kupakia Google Picker umeisha. Jaribu tena.'));
        },
      });
    };

    if (window.gapi?.load) {
      initGapiPicker();
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${GAPI_SCRIPT_SRC}"]`,
    );
    if (existingScript) {
      existingScript.addEventListener('load', initGapiPicker, { once: true });
      existingScript.addEventListener(
        'error',
        () => {
          pickerLoaderPromise = null;
          reject(new Error('Imeshindwa kupakia script ya Google API.'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GAPI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = initGapiPicker;
    script.onerror = () => {
      pickerLoaderPromise = null;
      reject(new Error('Imeshindwa kupakua Google Picker kutoka Google. Angalia intaneti yako.'));
    };
    document.head.appendChild(script);
  });

  return pickerLoaderPromise;
}

export async function openGooglePicker(options: {
  accessToken: string;
  filterMode?: PickerFilterMode;
  multiSelect?: boolean;
  title?: string;
}): Promise<PickedDriveFile[]> {
  const { accessToken, filterMode = 'all', multiSelect = false, title } = options;
  if (!accessToken) {
    throw new Error('Ingia kwanza na akaunti yako ya Google ili kufungua Google Picker.');
  }

  const pickerNs = await loadGooglePickerApi();

  const pickerOrigin =
    window.location.ancestorOrigins && window.location.ancestorOrigins.length > 0
      ? window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1]
      : window.location.origin;

  return new Promise<PickedDriveFile[]>((resolve) => {
    const builder = new pickerNs.PickerBuilder()
      .setOAuthToken(accessToken)
      .setOrigin(pickerOrigin);

    if (title) {
      builder.setTitle(title);
    }

    if (multiSelect) {
      builder.enableFeature(pickerNs.Feature.MULTISELECT_ENABLED);
    }

    switch (filterMode) {
      case 'documents':
        builder.addView(pickerNs.ViewId.DOCUMENTS);
        break;
      case 'spreadsheets':
        builder.addView(pickerNs.ViewId.SPREADSHEETS);
        break;
      case 'presentations':
        builder.addView(pickerNs.ViewId.PRESENTATIONS);
        break;
      case 'forms':
        builder.addView(pickerNs.ViewId.FORMS);
        break;
      case 'images_pdf': {
        const idView = new pickerNs.DocsView(pickerNs.ViewId.DOCS)
          .setMimeTypes('image/jpeg,image/png,image/webp,application/pdf')
          .setIncludeFolders(true);
        builder.addView(idView);
        break;
      }
      case 'folders': {
        const folderView = new pickerNs.DocsView(pickerNs.ViewId.FOLDERS)
          .setSelectFolderEnabled(true)
          .setIncludeFolders(true);
        builder.addView(folderView);
        break;
      }
      case 'all':
      default:
        builder.addView(pickerNs.ViewId.DOCS);
        break;
    }

    builder.setCallback((data: GooglePickerCallbackData) => {
      if (data.action === pickerNs.Action.PICKED) {
        const pickedAt = new Date().toISOString();
        const docs = (data.docs || [])
          .filter((d) => Boolean(d.id))
          .map((d) => ({
            id: String(d.id),
            name: d.name || 'Faili la Google Drive',
            mimeType: d.mimeType || 'application/octet-stream',
            url: d.url || `https://drive.google.com/file/d/${d.id}/view`,
            iconUrl: d.iconUrl,
            sizeBytes: typeof d.sizeBytes === 'number' ? d.sizeBytes : undefined,
            lastEditedUtc: typeof d.lastEditedUtc === 'number' ? d.lastEditedUtc : undefined,
            description: d.description,
            serviceId: d.serviceId,
            pickedAt,
          }));
        resolve(docs);
      } else if (data.action === pickerNs.Action.CANCEL) {
        resolve([]);
      }
    });

    const picker = builder.build();
    picker.setVisible(true);
  });
}

async function driveJsonFetch<T>(url: string, accessToken: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new WorkspaceAuthExpiredError();
  }

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (!res.ok) {
    const errObj = parsed.error as { message?: string } | undefined;
    throw new Error(
      errObj?.message || `Hitilafu ya Google Drive API (${res.status}): Imeshindwa kukamilisha ombi.`,
    );
  }

  return parsed as T;
}

export async function getDriveFileMetadata(
  accessToken: string,
  fileId: string,
): Promise<DriveFileMetadata> {
  const fields = encodeURIComponent(
    'id,name,mimeType,size,webViewLink,iconLink,modifiedTime,description,owners(displayName,emailAddress)',
  );
  return driveJsonFetch<DriveFileMetadata>(
    `${DRIVE_API_BASE}/${encodeURIComponent(fileId)}?fields=${fields}`,
    accessToken,
  );
}

export async function renameOrUpdateDriveFileMetadata(
  accessToken: string,
  fileId: string,
  patch: { name?: string; description?: string },
): Promise<DriveFileMetadata> {
  const fields = encodeURIComponent(
    'id,name,mimeType,size,webViewLink,iconLink,modifiedTime,description',
  );
  return driveJsonFetch<DriveFileMetadata>(
    `${DRIVE_API_BASE}/${encodeURIComponent(fileId)}?fields=${fields}`,
    accessToken,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export async function trashDriveFile(accessToken: string, fileId: string): Promise<void> {
  await driveJsonFetch(`${DRIVE_API_BASE}/${encodeURIComponent(fileId)}`, accessToken, {
    method: 'PATCH',
    body: JSON.stringify({ trashed: true }),
  });
}

export function isGoogleWorkspaceDocumentMime(mimeType: string): boolean {
  return mimeType.startsWith('application/vnd.google-apps.');
}

export async function downloadDriveFileAsBrowserFile(
  accessToken: string,
  file: Pick<PickedDriveFile, 'id' | 'name' | 'mimeType'>,
): Promise<File> {
  const isWorkspaceDoc =
    isGoogleWorkspaceDocumentMime(file.mimeType) &&
    file.mimeType !== 'application/vnd.google-apps.folder';

  const url = isWorkspaceDoc
    ? `${DRIVE_API_BASE}/${encodeURIComponent(file.id)}/export?mimeType=application/pdf`
    : `${DRIVE_API_BASE}/${encodeURIComponent(file.id)}?alt=media`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401) {
    throw new WorkspaceAuthExpiredError();
  }

  if (!res.ok) {
    throw new Error(
      `Imeshindwa kupakua faili "${file.name}" kutoka Google Drive (${res.status}).`,
    );
  }

  const blob = await res.blob();
  const targetMime = isWorkspaceDoc
    ? 'application/pdf'
    : blob.type || file.mimeType || 'application/octet-stream';
  const targetName =
    isWorkspaceDoc && !file.name.toLowerCase().endsWith('.pdf')
      ? `${file.name}.pdf`
      : file.name;

  return new File([blob], targetName, { type: targetMime });
}

export function getFriendlyDriveTypeLabel(mimeType: string): string {
  switch (mimeType) {
    case 'application/vnd.google-apps.document':
      return 'Google Doc';
    case 'application/vnd.google-apps.spreadsheet':
      return 'Google Sheet';
    case 'application/vnd.google-apps.presentation':
      return 'Google Slides';
    case 'application/vnd.google-apps.form':
      return 'Google Form';
    case 'application/vnd.google-apps.folder':
      return 'Folda ya Drive';
    case 'application/pdf':
      return 'Faili la PDF';
    default:
      if (mimeType.startsWith('image/')) return 'Picha (Image)';
      return mimeType.split('/').pop()?.toUpperCase() || 'Faili';
  }
}

export function formatDriveFileSize(bytes?: number | string): string {
  const n = typeof bytes === 'string' ? Number(bytes) : bytes;
  if (!n || !Number.isFinite(n) || n <= 0) return '-';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
