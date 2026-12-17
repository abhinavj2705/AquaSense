import { Timestamp, type Firestore, type Query } from 'firebase-admin/firestore';
import { getDbOrHttp } from '../../lib/db';
import { HttpError } from '../../utils/httpError';
import { mapFirestoreError } from '../../utils/firestoreErrors';
import { paginate, type Page } from '../../utils/pagination';
import { toIso } from '../../utils/firestore';
import type {
  AlertStatus,
  DetectionBaseline,
  DetectionThresholds,
  SuspectedAlert,
} from '../../types/domain';
import { baselineSource } from '../../utils/baselineSource';

const ALERTS = 'alerts';
const DETECTION_STATES = 'detectionStates';

export interface ListAlertsParams {
  /** Restricts results to a user's region. */
  zoneIds?: string[] | null;
  limit: number;
  cursor: string | null;
  sensorId: string | null;
  zoneId: string | null;
  status: AlertStatus | null;
}

export interface AlertsService {
  list(params: ListAlertsParams): Promise<Page<SuspectedAlert>>;
  acknowledge(id: string): Promise<SuspectedAlert>;
  resolve(id: string): Promise<SuspectedAlert>;
}

function mapAlert(id: string, data: Record<string, unknown>): SuspectedAlert {
  const baseline = data['baseline'] as Partial<DetectionBaseline> | undefined;
  const thresholds = data['thresholds'] as Partial<DetectionThresholds> | undefined;
  return {
    id,
    sensorId: String(data['sensorId'] ?? ''),
    deviceId: String(data['deviceId'] ?? ''),
    zoneId: String(data['zoneId'] ?? ''),
    detectionEventId: String(data['detectionEventId'] ?? ''),
    status: (data['status'] as AlertStatus | undefined) ?? 'active',
    kind: (data['kind'] as SuspectedAlert['kind'] | undefined) ?? 'suspected_leak',
    severity: (data['severity'] as SuspectedAlert['severity'] | undefined) ?? null,
    tankLevelPct: typeof data['tankLevelPct'] === 'number' ? data['tankLevelPct'] : null,
    confirmed: false,
    reasons: Array.isArray(data['reasons']) ? (data['reasons'] as SuspectedAlert['reasons']) : [],
    observed: {
      flowRate: Number((data['observed'] as { flowRate?: unknown } | undefined)?.flowRate ?? 0),
      pressure: Number((data['observed'] as { pressure?: unknown } | undefined)?.pressure ?? 0),
    },
    thresholds: {
      flowHigh: Number(thresholds?.flowHigh ?? 0),
      pressureLow: Number(thresholds?.pressureLow ?? 0),
    },
    baseline: {
      flow: typeof baseline?.flow === 'number' ? baseline.flow : null,
      pressure: typeof baseline?.pressure === 'number' ? baseline.pressure : null,
      samples: Number(baseline?.samples ?? 0),
      source: baselineSource(baseline?.source),
    },
    streak: Number(data['streak'] ?? 0),
    readingId: String(data['readingId'] ?? ''),
    createdAt: toIso(data['createdAt']),
    updatedAt: toIso(data['updatedAt']),
    acknowledgedAt: toIso(data['acknowledgedAt']),
    resolvedAt: toIso(data['resolvedAt']),
  };
}

export async function listAlerts(
  params: ListAlertsParams,
  db: Firestore = getDbOrHttp(),
): Promise<Page<SuspectedAlert>> {
  try {
    let query: Query = db.collection(ALERTS);
    if (params.sensorId) {
      query = query.where('sensorId', '==', params.sensorId);
    }
    if (params.zoneId) {
      query = query.where('zoneId', '==', params.zoneId);
    }
    if (params.zoneIds) {
      query = query.where('zoneId', 'in', params.zoneIds);
    }
    if (params.status) {
      query = query.where('status', '==', params.status);
    }
    query = query.orderBy('createdAt', 'desc').limit(params.limit + 1);

    if (params.cursor) {
      const cursorSnap = await db.collection(ALERTS).doc(params.cursor).get();
      if (!cursorSnap.exists) {
        throw new HttpError(400, 'INVALID_CURSOR', 'Cursor does not reference an existing alert');
      }
      const cursorData = cursorSnap.data() ?? {};
      if (params.sensorId && cursorData['sensorId'] !== params.sensorId) {
        throw new HttpError(400, 'INVALID_CURSOR', 'Cursor does not match the sensor filter');
      }
      if (params.zoneId && cursorData['zoneId'] !== params.zoneId) {
        throw new HttpError(400, 'INVALID_CURSOR', 'Cursor does not match the zone filter');
      }
      // No status check: status can change between two page requests, and
      // startAfter only needs the cursor's createdAt and id.
      query = query.startAfter(cursorSnap);
    }

    const snap = await query.get();
    return paginate(snap.docs, params.limit, (doc) => mapAlert(doc.id, doc.data()));
  } catch (err) {
    mapFirestoreError(err);
  }
}

export async function acknowledgeAlert(
  id: string,
  options: { db?: Firestore; nowMs?: number } = {},
): Promise<SuspectedAlert> {
  const db = options.db ?? getDbOrHttp();
  const now = Timestamp.fromMillis(options.nowMs ?? Date.now());
  try {
    return await db.runTransaction(async (tx) => {
      const ref = db.collection(ALERTS).doc(id);
      const snap = await tx.get(ref);
      if (!snap.exists) {
        throw new HttpError(404, 'ALERT_NOT_FOUND', `Alert ${id} does not exist`);
      }
      const data = snap.data() ?? {};
      const status = data['status'] as AlertStatus | undefined;
      if (status === 'resolved') {
        throw new HttpError(409, 'ALERT_NOT_ACTIVE', 'A resolved alert cannot be acknowledged');
      }
      if (status === 'acknowledged') {
        return mapAlert(snap.id, data);
      }
      tx.update(ref, {
        status: 'acknowledged',
        acknowledgedAt: now,
        updatedAt: now,
      });
      return mapAlert(snap.id, {
        ...data,
        status: 'acknowledged',
        acknowledgedAt: now,
        updatedAt: now,
      });
    });
  } catch (err) {
    mapFirestoreError(err);
  }
}

export async function resolveAlert(
  id: string,
  options: { db?: Firestore; nowMs?: number } = {},
): Promise<SuspectedAlert> {
  const db = options.db ?? getDbOrHttp();
  const now = Timestamp.fromMillis(options.nowMs ?? Date.now());
  try {
    return await db.runTransaction(async (tx) => {
      const ref = db.collection(ALERTS).doc(id);
      const snap = await tx.get(ref);
      if (!snap.exists) {
        throw new HttpError(404, 'ALERT_NOT_FOUND', `Alert ${id} does not exist`);
      }
      const data = snap.data() ?? {};
      const sensorId = data['sensorId'];
      const stateRef =
        typeof sensorId === 'string' && sensorId.length > 0
          ? db.collection(DETECTION_STATES).doc(sensorId)
          : null;
      const stateSnap = stateRef ? await tx.get(stateRef) : null;

      const status = data['status'] as AlertStatus | undefined;
      const alreadyResolved = status === 'resolved';
      if (!alreadyResolved) {
        tx.update(ref, {
          status: 'resolved',
          resolvedAt: now,
          updatedAt: now,
        });
      }
      if (
        stateRef &&
        stateSnap?.exists &&
        stateSnap.data()?.['activeAlertId'] === id
      ) {
        tx.update(stateRef, { activeAlertId: null, updatedAt: now });
      }

      return mapAlert(snap.id, {
        ...data,
        status: 'resolved',
        resolvedAt: alreadyResolved ? (data['resolvedAt'] ?? now) : now,
        updatedAt: alreadyResolved ? (data['updatedAt'] ?? now) : now,
      });
    });
  } catch (err) {
    mapFirestoreError(err);
  }
}

export const firestoreAlertsService: AlertsService = {
  list: (params) => listAlerts(params),
  acknowledge: (id) => acknowledgeAlert(id),
  resolve: (id) => resolveAlert(id),
};
