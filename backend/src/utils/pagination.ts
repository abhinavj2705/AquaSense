import type { QueryDocumentSnapshot } from 'firebase-admin/firestore';

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

/**
 * Normalise an optional `limit` query value into a bounded integer.
 * Invalid values fall back to the default rather than erroring, matching the
 * "lenient list query" behaviour documented in the API contract.
 */
export function normalizeLimit(raw: unknown, fallback: number = DEFAULT_PAGE_SIZE): number {
  const n =
    typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : Number.NaN;
  if (!Number.isFinite(n) || n <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(n), MAX_PAGE_SIZE);
}

/**
 * Build a page from `limit + 1` fetched documents. The extra document signals
 * that more results exist; its predecessor's id becomes the next cursor.
 */
export function paginate<T>(
  docs: QueryDocumentSnapshot[],
  limit: number,
  mapper: (doc: QueryDocumentSnapshot) => T,
): Page<T> {
  const hasMore = docs.length > limit;
  const pageDocs = hasMore ? docs.slice(0, limit) : docs;
  const data = pageDocs.map(mapper);
  const last = pageDocs[pageDocs.length - 1];
  return {
    data,
    nextCursor: hasMore && last ? last.id : null,
  };
}
