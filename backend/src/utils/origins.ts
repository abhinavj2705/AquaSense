/**
 * Parse a comma-separated CORS allowlist.
 * An empty/unset value yields an empty list (cross-origin denied), never a
 * silent wildcard. `*` is only ever returned when explicitly configured.
 */
export function parseOrigins(raw: string | undefined): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}
