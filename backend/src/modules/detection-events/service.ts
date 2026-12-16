import type { Firestore, Query } from 'firebase-admin/firestore';
import { getDbOrHttp } from '../../lib/db';
import { HttpError } from '../../utils/httpError';
import { mapFirestoreError } from '../../utils/firestoreErrors';
import { paginate, type Page } from '../../utils/pagination';
import { toIso } from '../../utils/firestore';
import type {
  DetectionBaseline,
  DetectionEvent,
  DetectionEventStatus,
  DetectionThresholds,
} from '../../types/domain';
import { baselineSource } from '../../utils/baselineSource';
import { eventAlertRelation } from './relation';

const DETECTION_EVENTS = 'detectionEvents';

export interface ListDetectionEventsParams {
  /** Restricts results to a user's region. */
  zoneIds?: string[] | null;
  limit: number;
  cursor: string | null;
  sensorId: string | null;
  zoneId: string | null;
  status: DetectionEventStatus | null;
}

export interface DetectionEventsService {
  list(params: ListDetectionEventsParams): Promise<Page<DetectionEvent>>;
}

function mapEvent(id: string, data: Record<string, unknown>): DetectionEvent {
  const baseline = data['baseline'] as Partial<DetectionBaseline> | undefined;
  const thresholds = data['thresholds'] as Partial<DetectionThresholds> | undefined;
  const alertId = (data['alertId'] as string | null | undefined) ?? null;
  const suppressionReason =
    (data['suppressionReason'] as DetectionEvent['suppressionReason']) ?? null;
  return {
    id,
    sensorId: String(data['sensorId'] ?? ''),
    deviceId: String(data['deviceId'] ?? ''),
    zoneId: String(data['zoneId'] ?? ''),
    status:
      (data['status'] as DetectionEventStatus | undefined) ??
      (alertId ? 'linked' : suppressionReason ? 'suppressed' : 'open'),
    alertId,
    alertRelation: eventAlertRelation(alertId, suppressionReason),
    suppressionReason,
    reasons: Array.isArray(data['reasons']) ? (data['reasons'] as DetectionEvent['reasons']) : [],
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
  };
}

export async function listDetectionEvents(
  params: ListDetectionEventsParams,
  db: Firestore = getDbOrHttp(),
): Promise<Page<DetectionEvent>> {
  try {
    let query: Query = db.collection(DETECTION_EVENTS);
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
      const cursorSnap = await db.collection(DETECTION_EVENTS).doc(params.cursor).get();
      if (!cursorSnap.exists) {
        throw new HttpError(400, 'INVALID_CURSOR', 'Cursor does not reference an existing event');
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
    return paginate(snap.docs, params.limit, (doc) => mapEvent(doc.id, doc.data()));
  } catch (err) {
    mapFirestoreError(err);
  }
}

export const firestoreDetectionEventsService: DetectionEventsService = {
  list: (params) => listDetectionEvents(params),
};
