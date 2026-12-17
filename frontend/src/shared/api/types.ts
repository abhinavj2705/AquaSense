import type { Role } from '../lib/access.ts';
// Mirrors backend/src/types/domain.ts and the list/error envelopes.
export type ZoneStatus = 'active' | 'inactive' | 'maintenance';
export type SensorType = 'flow' | 'pressure' | 'combined';
export type SensorStatus = 'online' | 'offline' | 'maintenance';
export type AnomalyReason = 'HIGH_FLOW' | 'LOW_PRESSURE';
export type TankReason = 'TANK_HIGH' | 'FLOW_RESTRICTED' | 'TANK_RISING';
export type TankSeverity = 'normal' | 'warning' | 'critical' | 'emergency';
export interface TankConfig {
  warningPct: number;
  criticalPct: number;
  emergencyPct: number;
  capacityLitres?: number;
}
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
  tank: TankConfig | null;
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
  tankLevelPct: number | null;
  downstreamFlowRate: number | null;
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

export interface Alert extends Omit<DetectionRecord, 'reasons'> {
  reasons: (AnomalyReason | TankReason)[];
  severity: TankSeverity | null;
  tankLevelPct: number | null;
  detectionEventId: string;
  status: AlertStatus;
  kind: 'suspected_leak' | 'suspected_blockage' | 'overflow_risk';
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
  tank?: TankConfig;
}

/** The body of POST /api/sensors/readings, as the simulator (or a device) sends it. */
export interface ReadingInput {
  deviceId: string;
  flowRate: number;
  pressure: number;
  tankLevelPct?: number;
  downstreamFlowRate?: number;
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

export interface User {
  uid: string;
  email: string;
  name: string;
  role: Role | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  zoneIds: string[];
}

export interface AccessInput {
  status: 'APPROVED' | 'REJECTED';
  role?: Role;
  zoneIds?: string[];
}

export interface NetworkMap {
  area: string;
  width: number;
  height: number;
  image: string;
  main: string[];
  sub: string[];
  water: string[];
  markers: { id: string; name: string; x: number; y: number }[];
}

export interface SignInEvent {
  id: string;
  uid: string;
  email: string;
  createdAt: string | null;
}

export interface AuditEntry {
  id: string;
  actorEmail: string;
  action: string;
  targetUid: string;
  detail: { to?: { status: string; role: Role | null } };
  createdAt: string | null;
}

export type ComplaintStatus =
  | 'submitted' | 'assigned' | 'accepted' | 'in_progress' | 'completed' | 'verified' | 'rejected';
export type ComplaintAction = 'assign' | 'accept' | 'start' | 'complete' | 'verify' | 'reopen' | 'reject';

export interface Complaint {
  id: string;
  /** Whoever raised it, staff or citizen. */
  citizenUid: string;
  category: 'leak' | 'supply' | 'quality' | 'other';
  description: string;
  location: string;
  zoneId: string;
  zoneName: string;
  priority: 'low' | 'normal' | 'high';
  status: ComplaintStatus;
  workerUid: string | null;
  workerName: string | null;
  updates: { status: ComplaintStatus; at: string; byRole: string; note: string | null }[];
  files?: Attachment[];
  createdAt: string;
  updatedAt: string;
}

export interface ComplaintInput {
  category: Complaint['category'];
  description: string;
  location: string;
  zoneId: string;
}

export interface ComplaintChange {
  action: ComplaintAction;
  note?: string;
  workerUid?: string;
  priority?: Complaint['priority'];
}

export interface Area {
  id: string;
  name: string;
}

export interface Worker {
  uid: string;
  name: string;
  zoneIds: string[];
}

export interface Attachment {
  id: string;
  kind: 'report' | 'repair' | 'document';
  name: string;
  type: string;
  size: number;
  uploadedAt: string;
}
