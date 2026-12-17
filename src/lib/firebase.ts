import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import { formatFirestoreErrorMessageBn } from './firestoreErrorFormat';

export type FirebasePortalScope = 'merchant' | 'admin';

export const MERCHANT_FIREBASE_APP_NAME = 'payverify-merchant';
export const ADMIN_FIREBASE_APP_NAME = 'payverify-admin';

export interface PortalFirebaseRuntime {
  portal: FirebasePortalScope;
  appName: string;
  persistenceKey: string;
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  storage: FirebaseStorage;
}

function getOrCreateNamedApp(appName: string): FirebaseApp {
  const existing = getApps().find((candidate) => candidate.name === appName);
  if (existing) return existing;
  return initializeApp(firebaseConfig, appName);
}

function initPortalLocalAuth(app: FirebaseApp): Auth {
  try {
    return initializeAuth(app, {
      persistence: browserLocalPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    // Already initialized (e.g. module re-evaluation) — enforce localStorage persistence
    const existingAuth = getAuth(app);
    void setPersistence(existingAuth, browserLocalPersistence).catch(() => undefined);
    return existingAuth;
  }
}

function createPortalRuntime(
  portal: FirebasePortalScope,
  appName: string
): PortalFirebaseRuntime {
  const app = getOrCreateNamedApp(appName);
  const authInstance = initPortalLocalAuth(app);
  const dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  const storageInstance = getStorage(app);
  return {
    portal,
    appName,
    persistenceKey: `firebase:authUser:${firebaseConfig.apiKey}:${appName}`,
    app,
    auth: authInstance,
    db: dbInstance,
    storage: storageInstance,
  };
}

// Completely separate Firebase App + Auth + Firestore + Storage instances per portal.
// Both use browserLocalPersistence (window.localStorage) with distinct persistence keys so:
// 1. Merchant (/login, /store/*, /) and Super Admin (/admin) NEVER share auth state or log each other out (even same Gmail).
// 2. Signed-in sessions survive browser/tab closes and device restarts across a 3-day sliding inactivity window per portal.
export const merchantFirebaseRuntime = createPortalRuntime('merchant', MERCHANT_FIREBASE_APP_NAME);
export const adminFirebaseRuntime = createPortalRuntime('admin', ADMIN_FIREBASE_APP_NAME);

export function getPortalFirebaseRuntime(portal: FirebasePortalScope): PortalFirebaseRuntime {
  return portal === 'admin' ? adminFirebaseRuntime : merchantFirebaseRuntime;
}

export function createGoogleAuthProvider(loginHint?: string | null): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  const params: Record<string, string> = { prompt: 'select_account' };
  const cleanedHint = typeof loginHint === 'string' ? loginHint.trim().toLowerCase() : '';
  if (cleanedHint) {
    params.login_hint = cleanedHint;
  }
  provider.setCustomParameters(params);
  return provider;
}

// Default exports for public read-only helpers (e.g. hosted payment page config)
export const db = merchantFirebaseRuntime.db;
export const auth = merchantFirebaseRuntime.auth;
export const storage = merchantFirebaseRuntime.storage;
export const googleProvider = createGoogleAuthProvider();
export const firebaseProjectConfig = firebaseConfig;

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
  code?: string | null;
  online?: boolean;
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

function resolveDefaultAuthForError(): Auth {
  if (typeof window !== 'undefined') {
    const clean = window.location.pathname.replace(/\/+$/, '') || '/';
    if (clean === '/admin' || clean.startsWith('/admin/')) {
      return adminFirebaseRuntime.auth;
    }
  }
  return merchantFirebaseRuntime.auth;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  authInstance?: Auth
): never {
  const activeAuth = authInstance ?? resolveDefaultAuthForError();
  const errorCode =
    error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
      ? String((error as { code: string }).code)
      : null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    code: errorCode,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    authInfo: {
      userId: activeAuth.currentUser?.uid,
      email: activeAuth.currentUser?.email,
      emailVerified: activeAuth.currentUser?.emailVerified,
      isAnonymous: activeAuth.currentUser?.isAnonymous,
      tenantId: activeAuth.currentUser?.tenantId,
      providerInfo:
        activeAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  const friendlyErr = new Error(
    formatFirestoreErrorMessageBn(error, undefined, operationType)
  ) as Error & { firestoreDebug?: FirestoreErrorInfo };
  friendlyErr.firestoreDebug = errInfo;
  throw friendlyErr;
}

async function testConnection() {
  try {
    await getDocFromServer(doc(merchantFirebaseRuntime.db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
