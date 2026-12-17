import {
  Timestamp,
  type DocumentReference,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
  type Transaction,
} from 'firebase-admin/firestore';
import { getDbOrHttp } from '../../lib/db';
import { env } from '../../config/env';
import { HttpError } from '../../utils/httpError';
import { paginate, type Page } from '../../utils/pagination';
import { toIso } from '../../utils/firestore';
import {
  isAlreadyExistsError,
  mapFirestoreError,
} from '../../utils/firestoreErrors';
import type {
  DetectionBaseline,
  DetectionThresholds,
  PipelineZone,
  Reading,
  ReadingDetection,
  ReadingOutcome,
  Sensor,
  SuspectedAlert,
  TankSeverity,
} from '../../types/domain';
import { baselineSource } from '../../utils/baselineSource';
import {
  BASELINE_QUERY_LIMIT,
  BASELINE_WINDOW,
  MAX_RECORDED_AT_FUTURE_SKEW_MS,
  evaluateDetection,
  needsOlderBaselineSamples,
  outcomeOf,
} from './detection';
import { detectionEventId, readingDocumentId, suspectedAlertId } from './ids';
import { assessTank, SEVERITY_ORDER, TANK_STREAK } from './tank';
import type { IngestReadingInput } from './schema';
import { storedZoneSchema } from '../zones/schema';
import type {
  ActiveAlertSnapshot,
  AnchoredReference,
  DetectionState,
  EpisodeSnapshot,
  PriorReadingSnapshot,
  ReadingObservation,
} from './types';

const READINGS = 'readings';
const SENSORS = 'sensors';
const ZONES = 'pipelineZones';
const DETECTION_STATES = 'detectionStates';
const DETECTION_EVENTS = 'detectionEvents';
const ALERTS = 'alerts';

export interface ListReadingsParams {
  /** Restricts results to a user's region. */
  zoneIds?: string[] | null;
  limit: number;
  cursor: string | null;
  sensorId: string | null;
  zoneId: string | null;
}

export interface IngestReadingResult extends ReadingOutcome {
  reading: Reading;
  duplicate: boolean;
  /** True only when this request created the record. */
  eventCreated: boolean;
  alertCreated: boolean;
  detection: ReadingDetection | null;
}

export interface ReadingsService {
  ingest(input: IngestReadingInput): Promise<IngestReadingResult>;
  list(params: ListReadingsParams): Promise<Page<Reading>>;
}

function mapDetection(value: unknown): ReadingDetection | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const detection = value as Partial<ReadingDetection>;
  const baseline = detection.baseline as Partial<DetectionBaseline> | undefined;
  const thresholds = detection.thresholds as Partial<DetectionThresholds> | undefined;
  return {
    anomalous: detection.anomalous === true,
    baselineEligible: detection.baselineEligible === true,
    reasons: Array.isArray(detection.reasons) ? detection.reasons : [],
    streak: Number(detection.streak ?? 0),
    baseline: {
      flow: typeof baseline?.flow === 'number' ? baseline.flow : null,
      pressure: typeof baseline?.pressure === 'number' ? baseline.pressure : null,
      samples: Number(baseline?.samples ?? 0),
      source: baselineSource(baseline?.source),
    },
    thresholds: {
      flowHigh: Number(thresholds?.flowHigh ?? 0),
      pressureLow: Number(thresholds?.pressureLow ?? 0),
    },
  };
}

function mapReading(id: string, data: Record<string, unknown>): Reading {
  return {
    id,
    sensorId: String(data['sensorId'] ?? ''),
    deviceId: String(data['deviceId'] ?? ''),
    zoneId: String(data['zoneId'] ?? ''),
    zoneName: String(data['zoneName'] ?? ''),
    flowRate: Number(data['flowRate'] ?? 0),
    pressure: Number(data['pressure'] ?? 0),
    flowUnit: 'L/min',
    pressureUnit: 'bar',
    recordedAt: toIso(data['recordedAt']),
    ingestedAt: toIso(data['ingestedAt']),
    clientReadingId: (data['clientReadingId'] as string | null | undefined) ?? null,
    detection: mapDetection(data['detection']),
    tankLevelPct: typeof data['tankLevelPct'] === 'number' ? data['tankLevelPct'] : null,
    downstreamFlowRate: typeof data['downstreamFlowRate'] === 'number' ? data['downstreamFlowRate'] : null,
  };
}

function zoneFromData(id: string, data: Record<string, unknown>): PipelineZone {
  const parsed = storedZoneSchema.safeParse(data);
  if (!parsed.success) {
    // Never fall back to other limits: that could silently disable detection.
    throw new HttpError(500, 'INVALID_ZONE_CONFIGURATION', 'The pipeline zone configuration is invalid');
  }
  return {
    id,
    ...parsed.data,
    description: (data['description'] as string | null | undefined) ?? null,
    sensorCount: Number(data['sensorCount'] ?? 0),
    createdAt: toIso(data['createdAt']),
    updatedAt: toIso(data['updatedAt']),
  };
}

function sensorFromData(id: string, data: Record<string, unknown>): Sensor {
  return {
    id,
    deviceId: String(data['deviceId'] ?? ''),
    name: String(data['name'] ?? ''),
    zoneId: String(data['zoneId'] ?? ''),
    zoneName: String(data['zoneName'] ?? ''),
    type: (data['type'] as Sensor['type'] | undefined) ?? 'combined',
    status: (data['status'] as Sensor['status'] | undefined) ?? 'online',
    tank: (data['tank'] as Sensor['tank'] | undefined) ?? null,
    lastSeenAt: toIso(data['lastSeenAt']),
    createdAt: toIso(data['createdAt']),
    updatedAt: toIso(data['updatedAt']),
  };
}

function mapState(
  sensorId: string,
  zoneId: string,
  data: Record<string, unknown> | undefined,
): DetectionState | null {
  if (!data) {
    return null;
  }
  return {
    sensorId: String(data['sensorId'] ?? sensorId),
    zoneId: String(data['zoneId'] ?? zoneId),
    consecutiveAnomalies: Number(data['consecutiveAnomalies'] ?? 0),
    episode: (data['episode'] as EpisodeSnapshot | null | undefined) ?? null,
    reference: (data['reference'] as AnchoredReference | null | undefined) ?? null,
    lastReadingId: (data['lastReadingId'] as string | null | undefined) ?? null,
    lastReadingAt: (data['lastReadingAt'] as Timestamp | null | undefined) ?? null,
    lastAnomalyAt: (data['lastAnomalyAt'] as Timestamp | null | undefined) ?? null,
    lastEventId: (data['lastEventId'] as string | null | undefined) ?? null,
    lastEventAlertId: (data['lastEventAlertId'] as string | null | undefined) ?? null,
    activeAlertId: (data['activeAlertId'] as string | null | undefined) ?? null,
    lastAlertAt: (data['lastAlertAt'] as Timestamp | null | undefined) ?? null,
    updatedAt: (data['updatedAt'] as Timestamp | null | undefined) ?? null,
  };
}

async function resolveSensor(
  tx: Transaction,
  db: Firestore,
  input: IngestReadingInput,
): Promise<{ id: string; data: Record<string, unknown>; ref: DocumentReference }> {
  if (input.sensorId) {
    const ref = db.collection(SENSORS).doc(input.sensorId);
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new HttpError(404, 'SENSOR_NOT_FOUND', `Sensor ${input.sensorId} does not exist`);
    }
    return { id: snap.id, data: snap.data() ?? {}, ref };
  }

  const deviceId = input.deviceId as string;
  const snap = await tx.get(
    db.collection(SENSORS).where('deviceId', '==', deviceId).limit(1),
  );
  const doc = snap.docs[0];
  if (!doc) {
    throw new HttpError(404, 'SENSOR_NOT_FOUND', `Sensor with deviceId "${deviceId}" does not exist`);
  }
  return { id: doc.id, data: doc.data(), ref: doc.ref };
}

async function resolveZone(
  tx: Transaction,
  db: Firestore,
  zoneId: string,
): Promise<{ id: string; data: Record<string, unknown> }> {
  const snap = await tx.get(db.collection(ZONES).doc(zoneId));
  if (!snap.exists) {
    throw new HttpError(404, 'ZONE_NOT_FOUND', `Pipeline zone ${zoneId} does not exist`);
  }
  return { id: snap.id, data: snap.data() ?? {} };
}

function priorReadingsFromSnapshot(
  docs: readonly QueryDocumentSnapshot[],
): PriorReadingSnapshot[] {
  return docs.map((doc) => {
    const data = doc.data();
    const detection = data['detection'] as { baselineEligible?: unknown } | undefined;
    return {
      id: doc.id,
      flowRate: Number(data['flowRate'] ?? 0),
      pressure: Number(data['pressure'] ?? 0),
      baselineEligible: detection?.baselineEligible === true,
      zoneId: String(data['zoneId'] ?? ''),
      ingestedAtMs: (data['ingestedAt'] as Timestamp | undefined)?.toMillis() ?? 0,
    };
  });
}

function duplicateResult(reading: Reading, outcome: ReadingOutcome): IngestReadingResult {
  return {
    reading,
    duplicate: true,
    ...outcome,
    eventCreated: false,
    alertCreated: false,
    detection: reading.detection,
  };
}

/**
 * A retry must carry the measurement it first sent. A different one under the
 * same clientReadingId is a new reading that would otherwise be lost silently.
 */
function assertSameMeasurement(input: IngestReadingInput, data: Record<string, unknown>): void {
  const storedAt = (data['recordedAt'] as Timestamp | null | undefined)?.toMillis() ?? null;
  const sentAt = input.recordedAt ? Date.parse(input.recordedAt) : null;
  if (
    data['flowRate'] !== input.flowRate ||
    data['pressure'] !== input.pressure ||
    (data['tankLevelPct'] ?? undefined) !== input.tankLevelPct ||
    (data['downstreamFlowRate'] ?? undefined) !== input.downstreamFlowRate ||
    storedAt !== sentAt
  ) {
    throw new HttpError(
      409,
      'CLIENT_READING_ID_CONFLICT',
      'clientReadingId was already used for a different measurement',
    );
  }
}

/**
 * Rebuild the response for an already-stored reading. Readings stored before
 * `outcome` was persisted fall back to the ids derived from the reading, which
 * finds the event and alert that this exact reading created.
 */
async function loadDuplicate(
  tx: Transaction,
  db: Firestore,
  readingId: string,
  data: Record<string, unknown>,
  input: IngestReadingInput,
): Promise<IngestReadingResult> {
  assertSameMeasurement(input, data);
  const reading = mapReading(readingId, data);
  const stored = data['outcome'] as ReadingOutcome | undefined;
  if (stored) {
    return duplicateResult(reading, stored);
  }

  const eventId = detectionEventId(readingId);
  const event = await tx.get(db.collection(DETECTION_EVENTS).doc(eventId));
  const alert = await tx.get(db.collection(ALERTS).doc(suspectedAlertId(eventId)));
  return duplicateResult(reading, {
    detectionEventId: event.exists ? event.id : null,
    alertId: alert.exists && alert.data()?.['readingId'] === readingId ? alert.id : null,
    alertSuppressedReason: null,
  });
}

async function ingestWithTransaction(
  db: Firestore,
  input: IngestReadingInput,
  nowMs: number,
  cooldownMs: number,
  baselineMaxAgeMs: number,
): Promise<IngestReadingResult> {
  const ingestedAt = Timestamp.fromMillis(nowMs);
  const readingRefHolder: { ref: DocumentReference | null } = { ref: null };
  const { clientReadingId } = input;

  try {
    return await db.runTransaction(async (tx) => {
      const sensor = await resolveSensor(tx, db, input);
      const sensorModel = sensorFromData(sensor.id, sensor.data);
      if (!sensorModel.zoneId) {
        throw new HttpError(404, 'ZONE_NOT_FOUND', 'Sensor is not associated with a zone');
      }
      const zoneDoc = await resolveZone(tx, db, sensorModel.zoneId);

      const readingId = readingDocumentId(sensorModel.id, clientReadingId);
      const readingRef = db.collection(READINGS).doc(readingId);
      readingRefHolder.ref = readingRef;

      const existing = await tx.get(readingRef);
      if (existing.exists) {
        return loadDuplicate(tx, db, readingId, existing.data() ?? {}, input);
      }
      // Validated only when detection will run, so retries still get their result.
      const zone = zoneFromData(zoneDoc.id, zoneDoc.data);

      const priorSnap = await tx.get(
        db
          .collection(READINGS)
          .where('sensorId', '==', sensorModel.id)
          .orderBy('ingestedAt', 'desc')
          .limit(BASELINE_QUERY_LIMIT),
      );
      let priorReadings = priorReadingsFromSnapshot(priorSnap.docs);

      const stateRef = db.collection(DETECTION_STATES).doc(sensorModel.id);
      const stateSnap = await tx.get(stateRef);
      const state = mapState(sensorModel.id, sensorModel.zoneId, stateSnap.data());

      // Ineligible readings can push every sample out of the newest-20 window.
      // Fetch the newest eligible ones directly, bounded by count and age.
      const cutoffMs = nowMs - baselineMaxAgeMs;
      if (needsOlderBaselineSamples(priorReadings, state, sensorModel.zoneId, cutoffMs)) {
        const olderSnap = await tx.get(
          db
            .collection(READINGS)
            .where('sensorId', '==', sensorModel.id)
            .where('zoneId', '==', sensorModel.zoneId)
            .where('detection.baselineEligible', '==', true)
            .where('ingestedAt', '>=', Timestamp.fromMillis(cutoffMs))
            .orderBy('ingestedAt', 'desc')
            .limit(BASELINE_WINDOW),
        );
        priorReadings = priorReadingsFromSnapshot(olderSnap.docs);
      }

      let activeAlert: ActiveAlertSnapshot | null = null;
      if (state?.activeAlertId) {
        const alertSnap = await tx.get(db.collection(ALERTS).doc(state.activeAlertId));
        const alertData = alertSnap.data();
        if (
          alertSnap.exists &&
          (alertData?.['status'] === 'active' || alertData?.['status'] === 'acknowledged')
        ) {
          activeAlert = {
            id: alertSnap.id,
            status: alertData['status'] as 'active' | 'acknowledged',
          };
        }
      }

      const observation: ReadingObservation = {
        id: readingId,
        sensorId: sensorModel.id,
        deviceId: sensorModel.deviceId,
        zoneId: sensorModel.zoneId,
        zoneName: sensorModel.zoneName,
        flowRate: input.flowRate,
        pressure: input.pressure,
      };
      const decision = evaluateDetection({
        reading: observation,
        zone,
        priorReadings,
        state,
        activeAlert,
        nowMs,
        cooldownMs,
        baselineMaxAgeMs,
      });

      // Tank and blockage rules, only where someone configured a tank.
      const stored = stateSnap.data() ?? {};
      const sameZone = stored['zoneId'] === sensorModel.zoneId;
      let tankAlertId = sameZone ? ((stored['tankAlertId'] as string | null | undefined) ?? null) : null;
      let tankSeverity = sameZone ? ((stored['tankSeverity'] as TankSeverity | undefined) ?? 'normal') : 'normal';
      const sample = {
        flowRate: input.flowRate,
        tankLevelPct: input.tankLevelPct ?? null,
        downstreamFlowRate: input.downstreamFlowRate ?? null,
      };
      const assessment = sensorModel.tank
        ? assessTank(
            [
              sample,
              ...priorSnap.docs.slice(0, TANK_STREAK - 1).map((doc) => mapReading(doc.id, doc.data())),
            ],
            sensorModel.tank,
          )
        : null;
      let tankCreate: SuspectedAlert['id'] | null = null;
      let tankEscalate: string | null = null;
      if (assessment && assessment.severity !== 'normal') {
        const worse = SEVERITY_ORDER.indexOf(assessment.severity) > SEVERITY_ORDER.indexOf(tankSeverity);
        const open = tankAlertId ? (await tx.get(db.collection(ALERTS).doc(tankAlertId))).data() : undefined;
        const isOpen = open?.['status'] === 'active' || open?.['status'] === 'acknowledged';
        if (isOpen) {
          if (worse) tankEscalate = tankAlertId;
        } else if (!tankAlertId || worse) {
          // A resolved alert comes back only if things got worse.
          tankAlertId = tankCreate = `tank-${readingId}`;
        }
        if (worse) tankSeverity = assessment.severity;
      } else if (assessment) {
        tankAlertId = null;
        tankSeverity = 'normal';
      }

      const recordedAt = input.recordedAt
        ? Timestamp.fromDate(new Date(input.recordedAt))
        : null;

      const leakOutcome = outcomeOf(decision);
      const outcome = tankCreate ? { ...leakOutcome, alertId: tankCreate } : leakOutcome;
      const readingData: Record<string, unknown> = {
        sensorId: sensorModel.id,
        deviceId: sensorModel.deviceId,
        zoneId: sensorModel.zoneId,
        zoneName: sensorModel.zoneName,
        flowRate: input.flowRate,
        pressure: input.pressure,
        flowUnit: 'L/min',
        pressureUnit: 'bar',
        recordedAt,
        ingestedAt,
        clientReadingId,
        detection: decision.detection,
        outcome,
        ...(input.tankLevelPct !== undefined && { tankLevelPct: input.tankLevelPct }),
        ...(input.downstreamFlowRate !== undefined && { downstreamFlowRate: input.downstreamFlowRate }),
      };

      tx.create(readingRef, readingData);
      tx.set(stateRef, { ...decision.state, tankAlertId, tankSeverity });
      if (assessment && (tankCreate || tankEscalate)) {
        const kind = assessment.reasons.includes('FLOW_RESTRICTED') && assessment.severity !== 'emergency'
          ? 'suspected_blockage'
          : 'overflow_risk';
        const found = {
          kind,
          severity: assessment.severity,
          reasons: assessment.reasons,
          observed: { flowRate: input.flowRate, pressure: input.pressure },
          tankLevelPct: input.tankLevelPct ?? null,
          readingId,
          updatedAt: ingestedAt,
        };
        if (tankEscalate) tx.update(db.collection(ALERTS).doc(tankEscalate), found);
        else {
          tx.create(db.collection(ALERTS).doc(tankCreate!), {
            ...found,
            sensorId: sensorModel.id,
            deviceId: sensorModel.deviceId,
            zoneId: sensorModel.zoneId,
            detectionEventId: '',
            status: 'active',
            confirmed: false,
            thresholds: decision.detection.thresholds,
            baseline: decision.detection.baseline,
            streak: TANK_STREAK,
            createdAt: ingestedAt,
            acknowledgedAt: null,
            resolvedAt: null,
          });
        }
      }
      tx.update(sensor.ref, { lastSeenAt: ingestedAt, updatedAt: ingestedAt });

      if (decision.event) {
        tx.create(db.collection(DETECTION_EVENTS).doc(decision.event.id), decision.event);
      }
      if (decision.eventUpdate) {
        tx.update(db.collection(DETECTION_EVENTS).doc(decision.eventUpdate.id), {
          alertId: decision.eventUpdate.alertId,
          status: decision.eventUpdate.status,
          suppressionReason: decision.eventUpdate.suppressionReason,
          updatedAt: decision.eventUpdate.updatedAt,
        });
      }
      if (decision.alert) {
        tx.create(db.collection(ALERTS).doc(decision.alert.id), decision.alert);
      }

      return {
        reading: mapReading(readingId, readingData),
        duplicate: false,
        ...outcome,
        eventCreated: decision.event !== null,
        alertCreated: decision.alert !== null || tankCreate !== null,
        detection: decision.detection,
      };
    });
  } catch (err) {
    if (err instanceof HttpError) {
      throw err;
    }

    // Two identical submissions can both see a missing reading. Only one
    // transaction commits; the loser returns the already-stored reading.
    const readingRef = readingRefHolder.ref;
    if (isAlreadyExistsError(err) && readingRef) {
      try {
        const duplicate = await db.runTransaction(async (tx) => {
          const snap = await tx.get(readingRef);
          return snap.exists ? loadDuplicate(tx, db, snap.id, snap.data() ?? {}, input) : null;
        });
        if (duplicate) {
          return duplicate;
        }
      } catch (readErr) {
        mapFirestoreError(readErr);
      }
    }

    mapFirestoreError(err);
  }
}

export async function ingestReading(
  input: IngestReadingInput,
  options: {
    db?: Firestore;
    nowMs?: number;
    cooldownMs?: number;
    baselineMaxAgeMs?: number;
  } = {},
): Promise<IngestReadingResult> {
  const db = options.db ?? getDbOrHttp();
  const nowMs = options.nowMs ?? Date.now();
  const cooldownMs = options.cooldownMs ?? env.ALERT_COOLDOWN_MS;

  if (input.recordedAt) {
    const recordedMs = Date.parse(input.recordedAt);
    if (!Number.isFinite(recordedMs)) {
      throw new HttpError(400, 'INVALID_TIMESTAMP', 'recordedAt must be a valid ISO-8601 timestamp');
    }
    if (recordedMs > nowMs + MAX_RECORDED_AT_FUTURE_SKEW_MS) {
      throw new HttpError(400, 'INVALID_TIMESTAMP', 'recordedAt must not be in the future');
    }
  }

  const baselineMaxAgeMs = options.baselineMaxAgeMs ?? env.BASELINE_MAX_AGE_MS;

  return ingestWithTransaction(db, input, nowMs, cooldownMs, baselineMaxAgeMs);
}

export async function listReadings(
  params: ListReadingsParams,
  db: Firestore = getDbOrHttp(),
): Promise<Page<Reading>> {
  try {
    let query: Query = db.collection(READINGS);
    if (params.sensorId) {
      query = query.where('sensorId', '==', params.sensorId);
    }
    if (params.zoneId) {
      query = query.where('zoneId', '==', params.zoneId);
    }
    if (params.zoneIds) {
      query = query.where('zoneId', 'in', params.zoneIds);
    }
    query = query.orderBy('ingestedAt', 'desc').limit(params.limit + 1);

    if (params.cursor) {
      const cursorSnap = await db.collection(READINGS).doc(params.cursor).get();
      if (!cursorSnap.exists) {
        throw new HttpError(
          400,
          'INVALID_CURSOR',
          'Cursor does not reference an existing reading',
        );
      }
      const cursorData = cursorSnap.data() ?? {};
      if (params.sensorId && cursorData['sensorId'] !== params.sensorId) {
        throw new HttpError(400, 'INVALID_CURSOR', 'Cursor does not match the sensor filter');
      }
      if (params.zoneId && cursorData['zoneId'] !== params.zoneId) {
        throw new HttpError(400, 'INVALID_CURSOR', 'Cursor does not match the zone filter');
      }
      query = query.startAfter(cursorSnap);
    }

    const snap = await query.get();
    return paginate(snap.docs, params.limit, (doc) => mapReading(doc.id, doc.data()));
  } catch (err) {
    mapFirestoreError(err);
  }
}

export const firestoreReadingsService: ReadingsService = {
  ingest: (input) => ingestReading(input),
  list: (params) => listReadings(params),
};
