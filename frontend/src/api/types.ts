// Mirrors backend/src/types/domain.ts and the list/error envelopes.
export type ZoneStatus = 'active' | 'inactive' | 'maintenance';
export type SensorType = 'flow' | 'pressure' | 'combined';
export type SensorStatus = 'online' | 'offline' | 'maintenance';
export type AnomalyReason = 'HIGH_FLOW' | 'LOW_PRESSURE';
export type AlertStatus = 'active' | 'acknowledged' | 'resolved';
export type DetectionEventStatus = 'linked' | 'suppressed' | 'open';
export type SuppressionReason = 'active_alert' | 'cooldown' | 'episode_alert_resolved';

interface Range<U extends string> {
  min: number;
  max: number;
  unit: U;
}

export interface Zone {
  id: string;
  name: string;
  description: string | null;
  expectedFlowRate: Range<'L/min'>;
  expectedPressure: Range<'bar'>;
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
  lastSeenAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface Baseline {
  flow: number | null;
  pressure: number | null;
  samples: number;
  source: 'recent_normal' | 'anchored_reference' | 'zone';
}

export interface Thresholds {
  flowHigh: number;
  pressureLow: number;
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
  recordedAt: string | null;
  ingestedAt: string | null;
  clientReadingId: string | null;
  detection: {
    anomalous: boolean;
    baselineEligible: boolean;
    reasons: AnomalyReason[];
    streak: number;
    baseline: Baseline;
    thresholds: Thresholds;
  } | null;
}

interface DetectionRecord {
  id: string;
  sensorId: string;
  deviceId: string;
  zoneId: string;
  reasons: AnomalyReason[];
  observed: { flowRate: number; pressure: number };
  thresholds: Thresholds;
  baseline: Baseline;
  streak: number;
  readingId: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DetectionEvent extends DetectionRecord {
  status: DetectionEventStatus;
  alertId: string | null;
  alertRelation: 'created' | 'existing' | 'none';
  suppressionReason: SuppressionReason | null;
}

export interface Alert extends DetectionRecord {
  detectionEventId: string;
  status: AlertStatus;
  kind: 'suspected_leak';
  confirmed: false;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}

export interface Page<T> {
  data: T[];
  meta: { nextCursor: string | null };
}

export interface Health {
  status: 'ok';
  uptime: number;
  timestamp: string;
  firebase: 'ok' | 'degraded';
}

export interface ZoneInput {
  name: string;
  description?: string;
  expectedFlowRate: Range<'L/min'>;
  expectedPressure: Range<'bar'>;
  status: ZoneStatus;
}

export interface SensorInput {
  deviceId: string;
  name: string;
  zoneId: string;
  type: SensorType;
}

/** The body of POST /api/sensors/readings, as the simulator (or a device) sends it. */
export interface ReadingInput {
  deviceId: string;
  flowRate: number;
  pressure: number;
  recordedAt: string;
  clientReadingId: string;
}

export interface IngestResult {
  data: Reading;
  meta: {
    duplicate: boolean;
    eventCreated: boolean;
    alertCreated: boolean;
    detectionEventId: string | null;
    alertId: string | null;
    alertSuppressedReason: SuppressionReason | null;
  };
}

export interface Readiness {
  status: string;
  firebase: string;
  /** Set only by the local demo server. */
  storage?: 'in-memory';
}
