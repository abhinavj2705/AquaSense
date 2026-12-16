import { formatAge, formatTime } from '../lib/format.ts';

export function LastSeen({ at }: { at: string | null }) {
  return <span title={formatTime(at)}>{formatAge(at)}</span>;
}
