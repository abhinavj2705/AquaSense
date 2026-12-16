import { z } from 'zod';

/**
 * Externally supplied Firestore document ids.
 *
 * Every id this application generates is alphanumeric with an optional `_`
 * prefix separator (Firestore auto ids, sha-256 hex, `rdg_`/`evt_`/`alt_`
 * hashes). The allowlist therefore rejects `/`, `.`, `..`, control characters
 * and whitespace before a value can reach a document path.
 */
export const MAX_DOCUMENT_ID_LENGTH = 128;

export const documentIdSchema = z
  .string()
  .min(1)
  .max(MAX_DOCUMENT_ID_LENGTH)
  .regex(/^[A-Za-z0-9_-]+$/, 'Only letters, digits, "_" and "-" are allowed')
  // Firestore reserves ids of the form __name__.
  .refine((value) => !/^__.*__$/.test(value), 'Reserved identifier');
