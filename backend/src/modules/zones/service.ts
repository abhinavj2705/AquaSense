import { FieldValue } from 'firebase-admin/firestore';
import { getDbOrHttp } from '../../lib/db';
import { toIso } from '../../utils/firestore';
import { paginate, type Page } from '../../utils/pagination';
import { HttpError } from '../../utils/httpError';
import type { PipelineZone } from '../../types/domain';
import type { CreateZoneInput } from './schema';

const COLLECTION = 'pipelineZones';

function mapZone(id: string, data: Record<string, unknown>): PipelineZone {
  return {
    id,
    name: String(data['name'] ?? ''),
    description: (data['description'] as string | undefined) ?? null,
    expectedFlowRate: data['expectedFlowRate'] as PipelineZone['expectedFlowRate'],
    expectedPressure: data['expectedPressure'] as PipelineZone['expectedPressure'],
    status: (data['status'] as PipelineZone['status'] | undefined) ?? 'active',
    sensorCount: Number(data['sensorCount'] ?? 0),
    createdAt: toIso(data['createdAt']),
    updatedAt: toIso(data['updatedAt']),
  };
}

export async function createZone(input: CreateZoneInput): Promise<PipelineZone> {
  const db = getDbOrHttp();
  const ref = await db.collection(COLLECTION).add({
    ...input,
    sensorCount: 0,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  const snap = await ref.get();
  return mapZone(snap.id, snap.data() ?? {});
}

export async function getZones(ids: string[]): Promise<PipelineZone[]> {
  const db = getDbOrHttp();
  const snaps = await Promise.all(ids.map((id) => db.collection(COLLECTION).doc(id).get()));
  return snaps.filter((snap) => snap.exists).map((snap) => mapZone(snap.id, snap.data() ?? {}));
}

export interface ListZonesParams {
  limit: number;
  cursor: string | null;
}

export async function listZones(params: ListZonesParams): Promise<Page<PipelineZone>> {
  const db = getDbOrHttp();
  let query = db
    .collection(COLLECTION)
    .orderBy('createdAt', 'desc')
    .limit(params.limit + 1);

  if (params.cursor) {
    const cursorSnap = await db.collection(COLLECTION).doc(params.cursor).get();
    if (!cursorSnap.exists) {
      throw new HttpError(400, 'INVALID_CURSOR', 'Cursor does not reference an existing document');
    }
    query = query.startAfter(cursorSnap);
  }

  const snap = await query.get();
  return paginate(snap.docs, params.limit, (doc) => mapZone(doc.id, doc.data()));
}
