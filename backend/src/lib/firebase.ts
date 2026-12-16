import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { env } from '../config/env';

let initialized = false;

/**
 * Initialise the Firebase Admin SDK once. Throws if no credentials are
 * configured so the caller can decide whether that is fatal.
 */
export function initFirebase(): void {
  if (initialized || getApps().length > 0) {
    initialized = true;
    return;
  }

  if (!env.FIREBASE_SERVICE_ACCOUNT && !env.GOOGLE_APPLICATION_CREDENTIALS) {
    throw new Error(
      'Firebase credentials are not configured. Set FIREBASE_SERVICE_ACCOUNT (base64 JSON) ' +
        'or GOOGLE_APPLICATION_CREDENTIALS (path to a service account file).',
    );
  }

  const credential = env.FIREBASE_SERVICE_ACCOUNT
    ? cert(
        JSON.parse(
          Buffer.from(env.FIREBASE_SERVICE_ACCOUNT, 'base64').toString('utf8'),
        ) as ServiceAccount,
      )
    : applicationDefault();

  initializeApp({
    credential,
    ...(env.FIREBASE_PROJECT_ID ? { projectId: env.FIREBASE_PROJECT_ID } : {}),
  });
  initialized = true;
}

export function isFirebaseReady(): boolean {
  return getApps().length > 0;
}

/**
 * Lazily initialise (if needed) and return the Firestore instance.
 * Called from services at request time so importing the app never requires
 * credentials (important for tests and health checks).
 */
export function getDb(): Firestore {
  if (!isFirebaseReady()) {
    initFirebase();
  }
  return getFirestore();
}
