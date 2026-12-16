import type { DetectionBaseline } from '../types/domain';

/** Parse a stored baseline source; anything unrecognised reads as `zone`. */
export function baselineSource(value: unknown): DetectionBaseline['source'] {
  return value === 'recent_normal' || value === 'anchored_reference' ? value : 'zone';
}
