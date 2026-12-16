import { Timestamp } from 'firebase-admin/firestore';
import { env } from '../../config/env';
import { getDbOrHttp } from '../../lib/db';
import { HttpError } from '../../utils/httpError';
import { toIso } from '../../utils/firestore';
import { assertAccessChange, type AccessChange, type Principal, type Role } from './policy';

const USERS = 'users';
const SIGN_INS = 'signInEvents';
const AUDIT = 'auditLogs';
/** Exists once the first Super Admin has been created; never written again. */
const BOOTSTRAP = 'system/superAdminBootstrap';

/** What a verified sign-in token says. Never built from a request body. */
export interface Identity {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  /** When the person actually authenticated (seconds). Unchanged by token refreshes. */
  authTime?: number;
}

function toPrincipal(uid: string, data: Record<string, unknown>): Principal {
  return {
    uid,
    email: String(data['email'] ?? ''),
    name: String(data['name'] ?? ''),
    role: (data['role'] as Role | null | undefined) ?? null,
    status: (data['status'] as Principal['status'] | undefined) ?? 'PENDING',
    zoneIds: Array.isArray(data['zoneIds']) ? (data['zoneIds'] as string[]) : [],
  };
}

const auditEntry = (actor: Principal, action: string, targetUid: string, detail: object) => ({
  actorUid: actor.uid,
  actorEmail: actor.email,
  action,
  targetUid,
  detail,
  createdAt: Timestamp.now(),
});

const auditId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * The account for a verified identity, creating it as PENDING on first sight.
 * The configured bootstrap email becomes Super Admin once, in a transaction.
 */
export async function signIn(
  identity: Identity,
  bootstrapEmail = env.SUPER_ADMIN_BOOTSTRAP_EMAIL,
): Promise<Principal> {
  const { principal, lastAuthTime } = await accountFor(identity, bootstrapEmail);
  if (identity.authTime !== undefined && identity.authTime > lastAuthTime) {
    // A failed log entry must not lock anyone out.
    await recordSignIn(identity.uid, identity.authTime).catch(() => console.error('Could not record a sign-in'));
  }
  return principal;
}

/**
 * One event per authentication: a refreshed token carries the same authTime, so
 * it adds nothing. No token or credential is stored.
 */
async function recordSignIn(uid: string, authTime: number): Promise<void> {
  const db = getDbOrHttp();
  await db.runTransaction(async (tx) => {
    const userRef = db.collection(USERS).doc(uid);
    const user = (await tx.get(userRef)).data();
    if (!user || authTime <= Number(user['lastAuthTime'] ?? 0)) return;
    tx.update(userRef, { lastAuthTime: authTime });
    tx.set(db.collection(SIGN_INS).doc(`${uid}-${Math.floor(authTime * 1000)}`), {
      uid,
      email: user['email'] ?? '',
      createdAt: Timestamp.fromMillis(Math.floor(authTime * 1000)),
    });
  });
}

export async function listSignIns() {
  const snap = await getDbOrHttp().collection(SIGN_INS).orderBy('createdAt', 'desc').limit(100).get();
  return snap.docs.map((doc) => ({
    id: doc.id,
    uid: String(doc.data()['uid'] ?? ''),
    email: String(doc.data()['email'] ?? ''),
    createdAt: toIso(doc.data()['createdAt']),
  }));
}

async function accountFor(
  identity: Identity,
  bootstrapEmail: string | undefined,
): Promise<{ principal: Principal; lastAuthTime: number }> {
  const db = getDbOrHttp();
  const userRef = db.collection(USERS).doc(identity.uid);
  const mayBootstrap =
    identity.emailVerified &&
    bootstrapEmail !== undefined &&
    identity.email.toLowerCase() === bootstrapEmail.toLowerCase();

  const existing = await userRef.get();
  if (existing.exists) {
    const principal = toPrincipal(identity.uid, existing.data() ?? {});
    if (!mayBootstrap || principal.role === 'SUPER_ADMIN') {
      return { principal, lastAuthTime: Number(existing.data()?.['lastAuthTime'] ?? 0) };
    }
  }

  const lastAuthTime = Number(existing.data()?.['lastAuthTime'] ?? 0);
  const principal = await db.runTransaction(async (tx) => {
    const [bootstrapGroup, bootstrapId] = BOOTSTRAP.split('/') as [string, string];
    const bootstrapRef = db.collection(bootstrapGroup).doc(bootstrapId);
    const bootstrap = await tx.get(bootstrapRef);
    const current = await tx.get(userRef);
    const base = { email: identity.email, name: identity.name, createdAt: Timestamp.now() };

    if (mayBootstrap && !bootstrap.exists) {
      const data = { ...base, role: 'SUPER_ADMIN', status: 'APPROVED', zoneIds: [] };
      const principal = toPrincipal(identity.uid, data);
      tx.create(bootstrapRef, { uid: identity.uid, createdAt: Timestamp.now() });
      tx.set(userRef, data);
      tx.set(
        db.collection(AUDIT).doc(auditId()),
        auditEntry(principal, 'SUPER_ADMIN_BOOTSTRAP', identity.uid, {}),
      );
      return principal;
    }
    if (current.exists) return toPrincipal(identity.uid, current.data() ?? {});
    const data = { ...base, role: null, status: 'PENDING', zoneIds: [] };
    tx.create(userRef, data);
    return toPrincipal(identity.uid, data);
  });
  return { principal, lastAuthTime };
}

/** An Admin sees unassigned accounts and staff inside their own region. */
export async function listUsers(actor: Principal): Promise<Principal[]> {
  // shortcut: one page of 500 filtered in memory, paginate when there are more users.
  const snap = await getDbOrHttp().collection(USERS).limit(500).get();
  const users = snap.docs.map((doc) => toPrincipal(doc.id, doc.data()));
  if (actor.role === 'SUPER_ADMIN') return users;
  return users.filter(
    (user) =>
      user.role !== 'SUPER_ADMIN' &&
      user.role !== 'ADMIN' &&
      user.zoneIds.every((id) => actor.zoneIds.includes(id)),
  );
}

export async function setAccess(
  actorUid: string,
  targetUid: string,
  change: AccessChange,
): Promise<Principal> {
  const db = getDbOrHttp();
  const zoneIds = change.status === 'APPROVED' && change.role !== 'CITIZEN' ? change.zoneIds : [];
  const role = change.status === 'APPROVED' ? (change.role ?? null) : null;

  return db.runTransaction(async (tx) => {
    const actorSnap = await tx.get(db.collection(USERS).doc(actorUid));
    const targetRef = db.collection(USERS).doc(targetUid);
    const targetSnap = await tx.get(targetRef);
    if (!targetSnap.exists) throw new HttpError(404, 'USER_NOT_FOUND', 'No such user');
    // Re-read inside the transaction: an Admin demoted a moment ago cannot act.
    const actor = toPrincipal(actorUid, actorSnap.data() ?? {});
    const target = toPrincipal(targetUid, targetSnap.data() ?? {});
    assertAccessChange(actor, target, { ...change, zoneIds });
    for (const zoneId of zoneIds) {
      const zone = await tx.get(db.collection('pipelineZones').doc(zoneId));
      if (!zone.exists) throw new HttpError(404, 'ZONE_NOT_FOUND', `No zone ${zoneId}`);
    }
    const update = { status: change.status, role, zoneIds };
    tx.update(targetRef, update);
    tx.set(
      db.collection(AUDIT).doc(auditId()),
      auditEntry(actor, 'SET_ACCESS', targetUid, {
        from: { status: target.status, role: target.role, zoneIds: target.zoneIds },
        to: update,
      }),
    );
    return { ...target, ...update };
  });
}

/** For actions that have no transaction of their own. A failed entry is logged, not fatal. */
export async function recordAudit(actor: Principal, action: string, targetId: string): Promise<void> {
  try {
    const db = getDbOrHttp();
    await db.runTransaction(async (tx) => {
      tx.set(db.collection(AUDIT).doc(auditId()), auditEntry(actor, action, targetId, {}));
    });
  } catch {
    console.error('Could not write an audit entry');
  }
}

export async function listAudit() {
  const snap = await getDbOrHttp().collection(AUDIT).orderBy('createdAt', 'desc').limit(100).get();
  return snap.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
    createdAt: toIso(doc.data()['createdAt']),
  }));
}

/** The zone a stored document belongs to, for region checks before acting on it. */
export async function zoneOf(collection: 'alerts' | 'sensors', id: string): Promise<unknown> {
  const snap = await getDbOrHttp().collection(collection).doc(id).get();
  return snap.data()?.['zoneId'];
}

export async function zoneOfDevice(deviceId: string): Promise<unknown> {
  const snap = await getDbOrHttp().collection('sensors').where('deviceId', '==', deviceId).limit(1).get();
  return snap.docs[0]?.data()['zoneId'];
}
