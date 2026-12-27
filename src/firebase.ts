import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const FIRESTORE_DATABASE_ID =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-def5f753-30a4-45be-ab3e-ee2c5b8679c7';

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  {
    experimentalForceLongPolling: true,
    experimentalLongPollingOptions: {
      timeoutSeconds: 15,
    },
    ignoreUndefinedProperties: true,
  },
  FIRESTORE_DATABASE_ID,
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export async function getFirebaseIdToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export const SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/presentations.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.body.readonly',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/gmail.addons.current.action.compose',
  'https://www.googleapis.com/auth/gmail.addons.current.message.action',
  'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
  'https://www.googleapis.com/auth/gmail.addons.current.message.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.insert',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/gmail.metadata',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/gmail.settings.sharing',
  'https://www.googleapis.com/auth/contacts',
  'https://www.googleapis.com/auth/contacts.other.readonly',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/directory.readonly',
  'https://www.googleapis.com/auth/user.addresses.read',
  'https://www.googleapis.com/auth/user.birthday.read',
  'https://www.googleapis.com/auth/user.emails.read',
  'https://www.googleapis.com/auth/user.gender.read',
  'https://www.googleapis.com/auth/user.organization.read',
  'https://www.googleapis.com/auth/user.phonenumbers.read',
] as const;

export const workspaceGoogleProvider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  workspaceGoogleProvider.addScope(scope);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function verifyFirestoreConnection(contextLabel: string): Promise<{
  connected: boolean;
  databaseId: string;
  projectId: string;
  checkedAt: string;
}> {
  const checkedAt = new Date().toISOString();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    console.warn('[Firestore Connection Pending]', {
      context: contextLabel,
      projectId: firebaseConfig.projectId,
      databaseId: FIRESTORE_DATABASE_ID,
      error: 'Browser is currently offline.',
      checkedAt,
    });
    return {
      connected: false,
      databaseId: FIRESTORE_DATABASE_ID,
      projectId: firebaseConfig.projectId,
      checkedAt,
    };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    console.info('[Firestore Connection Confirmed]', {
      context: contextLabel,
      projectId: firebaseConfig.projectId,
      databaseId: FIRESTORE_DATABASE_ID,
      checkedAt,
    });
    return {
      connected: true,
      databaseId: FIRESTORE_DATABASE_ID,
      projectId: firebaseConfig.projectId,
      checkedAt,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    // Firestore denies read on /test/connection via security rules, which proves the server is reachable.
    if (msg.includes('permission-denied') || msg.includes('missing or insufficient permissions')) {
      console.info('[Firestore Connection Confirmed]', {
        context: contextLabel,
        projectId: firebaseConfig.projectId,
        databaseId: FIRESTORE_DATABASE_ID,
        serverReachable: true,
        checkedAt,
      });
      return {
        connected: true,
        databaseId: FIRESTORE_DATABASE_ID,
        projectId: firebaseConfig.projectId,
        checkedAt,
      };
    }

    const isOfflineErr =
      msg.includes('client is offline') ||
      msg.includes('unavailable') ||
      msg.includes('network') ||
      msg.includes('did not respond');

    if (
      isOfflineErr &&
      (contextLabel === 'app_boot' ||
        contextLabel === 'app_boot_retry' ||
        contextLabel === 'network_restored')
    ) {
      console.warn('[Firestore Connection Pending]', {
        context: contextLabel,
        projectId: firebaseConfig.projectId,
        databaseId: FIRESTORE_DATABASE_ID,
        error: error instanceof Error ? error.message : String(error),
        checkedAt,
      });
    } else {
      console.error('[Firestore Connection Failed]', {
        context: contextLabel,
        projectId: firebaseConfig.projectId,
        databaseId: FIRESTORE_DATABASE_ID,
        error: error instanceof Error ? error.message : String(error),
        checkedAt,
      });
    }
    return {
      connected: false,
      databaseId: FIRESTORE_DATABASE_ID,
      projectId: firebaseConfig.projectId,
      checkedAt,
    };
  }
}

export async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  const result = await verifyFirestoreConnection('app_boot');
  if (!result.connected) {
    const onOnline = () => {
      window.removeEventListener('online', onOnline);
      void verifyFirestoreConnection('network_restored');
    };
    window.addEventListener('online', onOnline, { once: true });
    if (navigator.onLine !== false) {
      window.setTimeout(() => {
        void verifyFirestoreConnection('app_boot_retry').then((retry) => {
          if (retry.connected) {
            window.removeEventListener('online', onOnline);
          }
        });
      }, 5000);
    }
  }
}

void testConnection();
