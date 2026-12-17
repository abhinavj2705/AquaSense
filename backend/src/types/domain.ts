export type ZoneStatus = 'active' | 'inactive' | 'maintenance';
export type SensorType = 'flow' | 'pressure' | 'combined';
export type SensorStatus = 'online' | 'offline' | 'maintenance';
export type AnomalyReason = 'HIGH_FLOW' | 'LOW_PRESSURE';
export type TankReason = 'TANK_HIGH' | 'FLOW_RESTRICTED' | 'TANK_RISING';
export type TankSeverity = 'normal' | 'warning' | 'critical' | 'emergency';
export type AlertKind = 'suspected_leak' | 'suspected_blockage' | 'overflow_risk';

/** A holding tank this sensor monitors. Only what someone configured. */
export interface TankConfig {
  warningPct: number;
  criticalPct: number;
  emergencyPct: number;
  capacityLitres?: number | undefined;
}

export interface TankAssessment {
  severity: TankSeverity;
  reasons: TankReason[];
}
/**
 * - `linked`: the event points at an alert (`alertId` is set). `alertRelation`
 *   says whether this event created it or an earlier alert covers it.
 * - `suppressed`: an alert was withheld and none covers the event (cooldown).
 * - `open`: no alert and no suppression reason. Never written by this code;
 *   only the fallback for a record without a stored status.
 */
export type DetectionEventStatus = 'linked' | 'suppressed' | 'open';
export type EventAlertRelation = 'created' | 'existing' | 'none';
export type AlertStatus = 'active' | 'acknowledged' | 'resolved';
/**
 * Why a reading that belongs to a detection event did not create an alert.
 * `episode_alert_resolved`: the alert covering this anomaly episode has been
 * resolved, but the episode has not ended (no normal reading yet).
 */
export type AlertSuppressionReason = 'active_alert' | 'cooldown' | 'episode_alert_resolved';

/** What ingesting a reading produced; stored so retries can return it. */
export interface ReadingOutcome {
  detectionEventId: string | null;
  /** Alert covering this reading (created by it or earlier), if any. */
  alertId: string | null;
  alertSuppressedReason: AlertSuppressionReason | null;
}

export interface ExpectedFlowRate {
  min: number;
  max: number;
  unit: 'L/min';
}

export interface ExpectedPressure {
  min: number;
  max: number;
  unit: 'bar';
}

export interface PipelineZone {
  id: string;
  name: string;
  description: string | null;
  expectedFlowRate: ExpectedFlowRate;
  expectedPressure: ExpectedPressure;
  status: ZoneStatus;
  sensorCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface Sensor {
  id: string;
  deviceId: string;
  name: string;
  zoneId: string;
  zoneName: string;
  type: SensorType;
  status: SensorStatus;
  tank: TankConfig | null;
  lastSeenAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DetectionBaseline {
  /**
   * Median of recent eligible readings, the anchored reference when fewer than
   * three exist, or null when zone thresholds are used.
   */
  flow: number | null;
  pressure: number | null;
  samples: number;
  source: 'recent_normal' | 'anchored_reference' | 'zone';
}

export interface DetectionThresholds {
  flowHigh: number;
  pressureLow: number;
}

export interface ReadingDetection {
  anomalous: boolean;
  /** May be used as a baseline sample. Never true for an anomalous reading. */
  baselineEligible: boolean;
  reasons: AnomalyReason[];
  /** Consecutive anomalous readings ending with this reading. */
  streak: number;
  baseline: DetectionBaseline;
  thresholds: DetectionThresholds;
}

export interface Reading {
  id: string;
  sensorId: string;
  deviceId: string;
  zoneId: string;
  zoneName: string;
  flowRate: number;
  pressure: number;
  flowUnit: 'L/min';
  pressureUnit: 'bar';
  /** Optional device-measured time; never used as the ingestion time. */
  recordedAt: string | null;
  /** Server-assigned ingestion time. */
  ingestedAt: string | null;
  clientReadingId: string | null;
  detection: ReadingDetection | null;
  /** Optional measurements; null when the device does not send them. */
  tankLevelPct: number | null;
  downstreamFlowRate: number | null;
}

export interface ObservedMeasurements {
  flowRate: number;
  pressure: number;
}

export interface DetectionEvent {
  id: string;
  sensorId: string;
  deviceId: string;
  zoneId: string;
  status: DetectionEventStatus;
  alertId: string | null;
  /** Derived from `alertId` and `suppressionReason`; not stored. */
  alertRelation: EventAlertRelation;
  suppressionReason: AlertSuppressionReason | null;
  reasons: AnomalyReason[];
  observed: ObservedMeasurements;
  thresholds: DetectionThresholds;
  baseline: DetectionBaseline;
  streak: number;
  readingId: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface SuspectedAlert {
  id: string;
  sensorId: string;
  deviceId: string;
  zoneId: string;
  detectionEventId: string;
  status: AlertStatus;
  /** Suspected only. Never a confirmed leak or blockage in this stage. */
  kind: AlertKind;
  /** Set for tank and blockage alerts only. */
  severity: TankSeverity | null;
  tankLevelPct: number | null;
  confirmed: false;
  reasons: (AnomalyReason | TankReason)[];
  observed: ObservedMeasurements;
  thresholds: DetectionThresholds;
  baseline: DetectionBaseline;
  streak: number;
  readingId: string;
  createdAt: string | null;
  updatedAt: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}
