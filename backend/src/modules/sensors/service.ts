import { createHash } from 'node:crypto';
import { FieldValue, type Firestore, type Query } from 'firebase-admin/firestore';
import { getDbOrHttp } from '../../lib/db';
import { toIso } from '../../utils/firestore';
import { paginate, type Page } from '../../utils/pagination';
import { HttpError } from '../../utils/httpError';
import type { Sensor, SensorStatus } from '../../types/domain';
import type { CreateSensorInput } from './schema';

const COLLECTION = 'sensors';
const ZONES = 'pipelineZones';

function mapSensor(id: string, data: Record<string, unknown>): Sensor {
  return {
    id,
    deviceId: String(data['deviceId'] ?? ''),
    name: String(data['name'] ?? ''),
    zoneId: String(data['zoneId'] ?? ''),
    zoneName: String(data['zoneName'] ?? ''),
    type: (data['type'] as Sensor['type'] | undefined) ?? 'combined',
    status: (data['status'] as SensorStatus | undefined) ?? 'online',
    tank: (data['tank'] as Sensor['tank'] | undefined) ?? null,
    lastSeenAt: toIso(data['lastSeenAt']),
    createdAt: toIso(data['createdAt']),
    updatedAt: toIso(data['updatedAt']),
  };
}

export async function createSensor(
  input: CreateSensorInput,
  db: Firestore = getDbOrHttp(),
): Promise<Sensor> {
  const zoneSnap = await db.collection(ZONES).doc(input.zoneId).get();
  if (!zoneSnap.exists) {
    throw new HttpError(404, 'ZONE_NOT_FOUND', `Pipeline zone ${input.zoneId} does not exist`);
  }
  const zoneName = String(zoneSnap.data()?.['name'] ?? '');

  // Deterministic, URL-safe document id derived from the device id. Using
  // DocumentReference.create() makes uniqueness atomic: the second concurrent
  // writer receives ALREADY_EXISTS instead of creating a duplicate.
  const ref = db.collection(COLLECTION).doc(sensorDocId(input.deviceId));
  try {
    await ref.create({
      ...input,
      zoneName,
      status: 'online',
      lastSeenAt: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    if (isAlreadyExistsError(err)) {
      throw new HttpError(
        409,
        'DEVICE_ID_CONFLICT',
        `A sensor with deviceId "${input.deviceId}" already exists`,
      );
    }
    throw err;
  }

  const snap = await ref.get();
  return mapSensor(snap.id, snap.data() ?? {});
}

/** Stable 64-char hex id derived from a device id (safe Firestore doc id). */
export function sensorDocId(deviceId: string): string {
  return createHash('sha256').update(deviceId, 'utf8').digest('hex');
}

function isAlreadyExistsError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  return code === 6 || code === 'already-exists' || code === 'ALREADY_EXISTS';
}

export interface ListSensorsParams {
  /** Restricts results to a user's region. */
  zoneIds?: string[] | null;
  limit: number;
  cursor: string | null;
  zoneId: string | null;
  status: SensorStatus | null;
}

export async function listSensors(params: ListSensorsParams): Promise<Page<Sensor>> {
  const db = getDbOrHttp();

  // NOTE: deliberately no orderBy() here. Combining where() + orderBy() would
  // require a composite index; single-field filters use Firestore's automatic
  // indexes and default __name__ ordering. Add ordering later with an index.
  let query: Query = db.collection(COLLECTION);
  if (params.zoneId) {
    query = query.where('zoneId', '==', params.zoneId);
  }
  if (params.zoneIds) {
    query = query.where('zoneId', 'in', params.zoneIds);
  }
  if (params.status) {
    query = query.where('status', '==', params.status);
  }
  query = query.limit(params.limit + 1);

  if (params.cursor) {
    const cursorSnap = await db.collection(COLLECTION).doc(params.cursor).get();
    if (!cursorSnap.exists) {
      throw new HttpError(400, 'INVALID_CURSOR', 'Cursor does not reference an existing document');
    }
    query = query.startAfter(cursorSnap);
  }

  const snap = await query.get();
  return paginate(snap.docs, params.limit, (doc) => mapSensor(doc.id, doc.data()));
}
