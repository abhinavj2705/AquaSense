import type { Firestore, Query } from 'firebase-admin/firestore';
import { getDbOrHttp } from '../../lib/db';
import { HttpError } from '../../utils/httpError';
import type { Principal } from '../auth/policy';
import { nextStatus, type Action, type Attachment, type Complaint } from './rules';

const COMPLAINTS = 'complaints';

const notFound = () => new HttpError(404, 'COMPLAINT_NOT_FOUND', 'No such complaint');

/** The complaints this person may see, newest first. */
export async function listComplaints(principal: Principal): Promise<Complaint[]> {
  const db: Firestore = getDbOrHttp();
  let query: Query = db.collection(COMPLAINTS);
  if (principal.role === 'CITIZEN') query = query.where('citizenUid', '==', principal.uid);
  else if (principal.role === 'WORKER') query = query.where('workerUid', '==', principal.uid);
  else if (principal.role !== 'SUPER_ADMIN') {
    if (principal.zoneIds.length === 0) return [];
    query = query.where('zoneId', 'in', principal.zoneIds);
  }
  // shortcut: up to 500, sorted here to need no composite index; paginate with
  // an orderBy and indexes once there are more complaints.
  const snap = await query.limit(500).get();
  return snap.docs
    .map((doc) => ({ ...(doc.data() as Omit<Complaint, 'id'>), id: doc.id }))
    .filter((c) => principal.role !== 'WORKER' || principal.zoneIds.includes(c.zoneId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** One complaint, only if this person may see it. Otherwise it does not exist. */
export async function getComplaint(principal: Principal, id: string): Promise<Complaint> {
  const snap = await getDbOrHttp().collection(COMPLAINTS).doc(id).get();
  if (!snap.exists) throw notFound();
  const complaint = { ...(snap.data() as Omit<Complaint, 'id'>), id };
  const inRegion = principal.zoneIds.includes(complaint.zoneId);
  const visible =
    principal.role === 'SUPER_ADMIN' ||
    (principal.role === 'CITIZEN' && complaint.citizenUid === principal.uid) ||
    (principal.role === 'WORKER' && complaint.workerUid === principal.uid && inRegion) ||
    ((principal.role === 'ADMIN' || principal.role === 'REGION_OFFICER') && inRegion);
  if (!visible) throw notFound();
  return complaint;
}

export async function addAttachment(
  db: Firestore,
  id: string,
  attachment: Attachment,
  limit: number,
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const ref = db.collection(COMPLAINTS).doc(id);
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound();
    const files = (snap.data()?.['files'] as Attachment[] | undefined) ?? [];
    if (files.length >= limit) throw new HttpError(409, 'TOO_MANY_FILES', `At most ${limit} files per complaint`);
    tx.update(ref, { files: [...files, attachment] });
  });
}

export async function createComplaint(
  principal: Principal,
  input: Pick<Complaint, 'category' | 'description' | 'location' | 'zoneId'>,
): Promise<Complaint> {
  const db = getDbOrHttp();
  const zone = await db.collection('pipelineZones').doc(input.zoneId).get();
  if (!zone.exists) throw new HttpError(404, 'ZONE_NOT_FOUND', 'Choose an existing area');
  const now = new Date().toISOString();
  const data: Omit<Complaint, 'id'> = {
    ...input,
    citizenUid: principal.uid,
    zoneName: String(zone.data()?.['name'] ?? ''),
    priority: 'normal',
    status: 'submitted',
    workerUid: null,
    workerName: null,
    updates: [{ status: 'submitted', at: now, byRole: 'CITIZEN', note: null }],
    createdAt: now,
    updatedAt: now,
  };
  const id = `c${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await db.runTransaction(async (tx) => tx.create(db.collection(COMPLAINTS).doc(id), data));
  return { ...data, id };
}

export async function changeComplaint(
  principal: Principal,
  id: string,
  change: {
    action: Action;
    note?: string | undefined;
    workerUid?: string | undefined;
    priority?: Complaint['priority'] | undefined;
  },
): Promise<Complaint> {
  const db = getDbOrHttp();
  return db.runTransaction(async (tx) => {
    const ref = db.collection(COMPLAINTS).doc(id);
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound();
    const complaint = { ...(snap.data() as Omit<Complaint, 'id'>), id };
    const status = nextStatus(principal, complaint, change.action, change.note);
    const now = new Date().toISOString();
    const update: Partial<Complaint> = {
      status,
      updatedAt: now,
      updates: [
        ...complaint.updates,
        { status, at: now, byRole: String(principal.role), note: change.note ?? null },
      ],
    };

    if (change.action === 'assign') {
      if (!change.workerUid) throw new HttpError(400, 'VALIDATION_ERROR', 'Choose a worker');
      const worker = (await tx.get(db.collection('users').doc(change.workerUid))).data();
      const zones = Array.isArray(worker?.['zoneIds']) ? (worker['zoneIds'] as string[]) : [];
      if (worker?.['role'] !== 'WORKER' || worker['status'] !== 'APPROVED' || !zones.includes(complaint.zoneId)) {
        // One answer for every reason, so this cannot be used to probe accounts.
        throw new HttpError(400, 'INVALID_WORKER', 'That worker is not available in this area');
      }
      update.workerUid = change.workerUid;
      update.workerName = String(worker['name'] || worker['email'] || '');
      update.priority = change.priority ?? complaint.priority;
    }

    tx.update(ref, update);
    return { ...complaint, ...update };
  });
}

/** Approved workers this person may assign, limited to their region. */
export async function listWorkers(principal: Principal) {
  const snap = await getDbOrHttp().collection('users').where('role', '==', 'WORKER').limit(500).get();
  return snap.docs
    .map((doc) => ({ uid: doc.id, data: doc.data() }))
    .filter(({ data }) => data['status'] === 'APPROVED')
    .map(({ uid, data }) => ({
      uid,
      name: String(data['name'] || data['email'] || ''),
      zoneIds: (data['zoneIds'] as string[]).filter(
        (id) => principal.role === 'SUPER_ADMIN' || principal.zoneIds.includes(id),
      ),
    }))
    .filter((worker) => worker.zoneIds.length > 0);
}

/** Area names only, so a citizen can say where the problem is. */
export async function listAreas() {
  const snap = await getDbOrHttp().collection('pipelineZones').limit(200).get();
  return snap.docs.map((doc) => ({ id: doc.id, name: String(doc.data()['name'] ?? '') }));
}
