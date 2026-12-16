import { readFileSync } from 'node:fs';
import {
  cert,
  getApps,
  initializeApp,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { env } from '../config/env';

let initialized = false;

/**
 * Read and parse the configured service account JSON.
 *
 * Both sources are parsed eagerly so invalid credentials fail at startup
 * (before listening) instead of on the first database request. Error messages
 * from readFileSync/JSON.parse never include credential contents.
 */
function readServiceAccount(): ServiceAccount {
  if (env.FIREBASE_SERVICE_ACCOUNT) {
    const json = Buffer.from(env.FIREBASE_SERVICE_ACCOUNT, 'base64').toString('utf8');
    return JSON.parse(json) as ServiceAccount;
  }

  if (!env.GOOGLE_APPLICATION_CREDENTIALS) {
    throw new Error(
      'Firebase credentials are not configured. Set FIREBASE_SERVICE_ACCOUNT (base64 JSON) ' +
        'or GOOGLE_APPLICATION_CREDENTIALS (path to a service account file).',
    );
  }

  return JSON.parse(readFileSync(env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8')) as ServiceAccount;
}

/**
 * Initialise the Firebase Admin SDK once. Throws if no credentials are
 * configured so the caller can decide whether that is fatal.
 */
export function initFirebase(): void {
  if (initialized || getApps().length > 0) {
    initialized = true;
    return;
  }

  // `cert()` validates the service account shape and private key eagerly.
  const credential = cert(readServiceAccount());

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

export type ReadinessReason = 'ok' | 'not_configured' | 'timeout' | 'error';

export interface ReadinessResult {
  ok: boolean;
  reason: ReadinessReason;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const error = new Error('Readiness check timed out');
      error.name = 'TimeoutError';
      reject(error);
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Perform a bounded, lightweight Firestore read to prove actual connectivity.
 * Reads a non-existent sentinel document (one read, no collection scan).
 * Never surfaces internal error details to callers.
 */
export async function checkFirestoreHealth(timeoutMs: number = 3000): Promise<ReadinessResult> {
  if (!isFirebaseReady()) {
    return { ok: false, reason: 'not_configured' };
  }
  try {
    const db = getFirestore();
    await withTimeout(db.collection('_health').doc('ping').get(), timeoutMs);
    return { ok: true, reason: 'ok' };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    return { ok: false, reason: name === 'TimeoutError' ? 'timeout' : 'error' };
  }
}
