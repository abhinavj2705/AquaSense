import type { Timestamp } from 'firebase-admin/firestore';
import type {
  AlertStatus,
  AlertSuppressionReason,
  AnomalyReason,
  DetectionBaseline,
  DetectionEventStatus,
  DetectionThresholds,
  ObservedMeasurements,
  ReadingDetection,
} from '../../types/domain';

/** Baseline and thresholds frozen by the first anomaly of an episode. */
export interface EpisodeSnapshot {
  baseline: DetectionBaseline;
  thresholds: DetectionThresholds;
}

/**
 * Fixed yardstick for which readings may teach the baseline. It does not move
 * while valid; only `lastQualifiedAt` advances.
 */
export interface AnchoredReference {
  flow: number;
  pressure: number;
  zoneId: string;
  establishedAt: Timestamp;
  /** Ingestion time of the newest eligible sample; drives expiry. */
  lastQualifiedAt: Timestamp;
}

/** Durable, per-sensor detection state. Firestore is the source of truth. */
export interface DetectionState {
  sensorId: string;
  zoneId: string;
  consecutiveAnomalies: number;
  /** Set while the streak is above zero. Null otherwise and on older records. */
  episode: EpisodeSnapshot | null;
  /** Null until three eligible samples exist, after expiry, and on older records. */
  reference: AnchoredReference | null;
  lastReadingId: string | null;
  lastReadingAt: Timestamp | null;
  lastAnomalyAt: Timestamp | null;
  /** Detection event for the current anomaly episode, if any. */
  lastEventId: string | null;
  /** Alert linked to the current event, if any. A resolved alert remains linked. */
  lastEventAlertId: string | null;
  /** Alert currently suppressing new alerts for this sensor, if any. */
  activeAlertId: string | null;
  /** Last alert creation time, used by the cooldown policy. */
  lastAlertAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PriorReadingSnapshot {
  id: string;
  flowRate: number;
  pressure: number;
  baselineEligible: boolean;
  zoneId: string;
  /** Server ingestion time; 0 when a record has none, which makes it too old. */
  ingestedAtMs: number;
}

export interface ActiveAlertSnapshot {
  id: string;
  status: AlertStatus;
}

export interface ReadingObservation {
  id: string;
  sensorId: string;
  deviceId: string;
  zoneId: string;
  zoneName: string;
  flowRate: number;
  pressure: number;
}

export interface DetectionEventDraft {
  id: string;
  sensorId: string;
  deviceId: string;
  zoneId: string;
  status: DetectionEventStatus;
  alertId: string | null;
  suppressionReason: AlertSuppressionReason | null;
  reasons: AnomalyReason[];
  observed: ObservedMeasurements;
  thresholds: DetectionThresholds;
  baseline: DetectionBaseline;
  streak: number;
  readingId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface DetectionEventUpdate {
  id: string;
  alertId: string;
  status: 'linked';
  suppressionReason: null;
  updatedAt: Timestamp;
}

export interface SuspectedAlertDraft {
  id: string;
  sensorId: string;
  deviceId: string;
  zoneId: string;
  detectionEventId: string;
  status: 'active';
  kind: 'suspected_leak';
  confirmed: false;
  reasons: AnomalyReason[];
  observed: ObservedMeasurements;
  thresholds: DetectionThresholds;
  baseline: DetectionBaseline;
  streak: number;
  readingId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  acknowledgedAt: null;
  resolvedAt: null;
}

export interface DetectionDecision {
  detection: ReadingDetection;
  state: DetectionState;
  event: DetectionEventDraft | null;
  eventUpdate: DetectionEventUpdate | null;
  alert: SuspectedAlertDraft | null;
  alertSuppressedReason: AlertSuppressionReason | null;
}
