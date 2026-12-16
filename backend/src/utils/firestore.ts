import { Timestamp } from 'firebase-admin/firestore';

/**
 * Convert a Firestore Timestamp (or ISO string) into an ISO-8601 string.
 * Returns null for missing/unresolved values (e.g. a just-written
 * serverTimestamp that has not been read back yet).
 */
export function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  if (value && typeof value === 'object' && 'toDate' in value) {
    const maybe = value as { toDate?: () => Date };
    if (typeof maybe.toDate === 'function') {
      return maybe.toDate().toISOString();
    }
  }
  return null;
}
