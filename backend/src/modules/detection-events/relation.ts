import type { DetectionEvent, EventAlertRelation } from '../../types/domain';

/** Pure: derived at read time so stored records need no migration. */
export function eventAlertRelation(
  alertId: string | null,
  suppressionReason: DetectionEvent['suppressionReason'],
): EventAlertRelation {
  if (!alertId) {
    return 'none';
  }
  return suppressionReason === 'active_alert' ? 'existing' : 'created';
}
