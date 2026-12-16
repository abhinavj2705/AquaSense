import type { Firestore } from 'firebase-admin/firestore';
import { getDb } from './firebase';
import { HttpError } from '../utils/httpError';

/**
 * Resolve Firestore lazily and translate "not configured" into a stable 503
 * instead of leaking an initialization error as a generic 500.
 */
export function getDbOrHttp(): Firestore {
  try {
    return getDb();
  } catch {
    throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'The database is unavailable');
  }
}
