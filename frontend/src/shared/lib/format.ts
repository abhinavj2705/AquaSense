/** What a sensor's stored status means: it is set by hand, not by hearing from the device. */
export const REGISTRATION = { online: 'Enabled', offline: 'Disabled', maintenance: 'Maintenance' } as const;

/** A round axis maximum at or above `value`, so gridline labels stay readable. */
export function niceMax(value: number): number {
  if (!(value > 0)) return 1;
  const unit = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 5, 10].find((s) => s * unit >= value) ?? 10;
  return step * unit;
}

export const formatTime = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'medium' }) : '—';

export const formatNumber = (value: number): string =>
  value.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** Count of a single page; "50+" when the backend says more exist. */
export const pageCount = (page: { data: unknown[]; meta: { nextCursor: string | null } }): string =>
  `${page.data.length}${page.meta.nextCursor ? '+' : ''}`;

/** How long ago a timestamp was. States age only; it does not judge connectivity. */
export function formatAge(iso: string | null, now = Date.now()): string {
  if (!iso) return 'Never';
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86_400)} d ago`;
}
