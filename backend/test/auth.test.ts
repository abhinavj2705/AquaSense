/**
 * Access control over the real app, routes, services and token verifier. Only
 * Firebase itself is replaced: an in-memory database and a token table.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Timestamp } from 'firebase-admin/firestore';
import { DemoFirestore, useAsFirebase } from './support/demoFirestore';

const BOOTSTRAP = 'boss@example.test';
const DEVICE_KEY = 'device-key-for-tests-only-0123456789';
Object.assign(process.env, {
  SUPER_ADMIN_BOOTSTRAP_EMAIL: BOOTSTRAP,
  DEVICE_API_KEY: DEVICE_KEY,
  RATE_LIMIT_MAX: '100000',
  WRITE_RATE_LIMIT_MAX: '100000',
});

const db = new DemoFirestore();
useAsFirebase(db);

/** What Firebase would say about each token. */
const tokens: Record<string, Record<string, unknown>> = {};
function token(uid: string, email = `${uid}@example.test`, extra: object = {}): string {
  tokens[`t-${uid}`] = {
    uid,
    email,
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
    ...extra,
  };
  return `t-${uid}`;
}
const firebaseAuth = require.resolve('firebase-admin/auth');
require.cache[firebaseAuth] = {
  id: firebaseAuth,
  filename: firebaseAuth,
  loaded: true,
  exports: {
    getAuth: () => ({
      verifyIdToken: async (value: string) => {
        const decoded = tokens[value];
        if (!decoded) throw new Error('invalid token');
        return decoded;
      },
    }),
  },
} as unknown as NodeJS.Module;

let server: Server;
let base: string;

before(async () => {
  const { createApp } = require('../src/app') as typeof import('../src/app');
  server = await new Promise((resolve) => {
    const instance = createApp().listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
after(() => server.close());

const person = (uid: string, role: string | null, zoneIds: string[] = [], status = 'APPROVED') => {
  db.seed(`users/${uid}`, { email: `${uid}@example.test`, name: uid, role, status, zoneIds });
  return token(uid);
};

const zone = (name: string) => ({
  name,
  expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
  expectedPressure: { min: 1, max: 4, unit: 'bar' },
  status: 'active',
  createdAt: Timestamp.now(),
});

beforeEach(() => {
  db.docs.clear();
  for (const id of ['north', 'south']) {
    db.seed(`pipelineZones/${id}`, zone(id));
    db.seed(`sensors/s-${id}`, { deviceId: `dev-${id}`, zoneId: id, zoneName: id, status: 'online' });
    db.seed(`alerts/a-${id}`, { zoneId: id, sensorId: `s-${id}`, status: 'active', createdAt: Timestamp.now() });
  }
});

async function call(method: string, path: string, auth?: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(auth ? { authorization: `Bearer ${auth}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = (await response.json()) as { data?: any; error?: { code: string } };
  return { status: response.status, data: json.data, code: json.error?.code };
}

let readingNumber = 0;
const reading = (sensorId: string) => ({
  sensorId,
  flowRate: 20,
  pressure: 2,
  clientReadingId: `r-${(readingNumber += 1)}`,
});

const PROTECTED: [string, string][] = [
  ['GET', '/zones'],
  ['GET', '/sensors'],
  ['GET', '/readings'],
  ['GET', '/detection-events'],
  ['GET', '/alerts'],
  ['PATCH', '/alerts/a-north/resolve'],
  ['POST', '/zones'],
  ['POST', '/sensors'],
  ['POST', '/sensors/readings'],
  ['GET', '/users'],
  ['GET', '/audit'],
];
const bodyFor = (method: string, path: string) =>
  method !== 'POST'
    ? undefined
    : path === '/zones'
      ? { ...zone('east'), createdAt: undefined }
      : path === '/sensors'
        ? { deviceId: 'new-dev', name: 'New', zoneId: 'north', type: 'combined' }
        : reading('s-north');

test('every protected route refuses missing, forged and non-Google tokens', async () => {
  const password = token('pw', 'pw@example.test', { firebase: { sign_in_provider: 'password' } });
  const unverified = token('unv', 'unv@example.test', { email_verified: false });
  for (const [method, path] of PROTECTED) {
    for (const auth of [undefined, 'forged', password, unverified]) {
      const result = await call(method, path, auth, bodyFor(method, path));
      assert.equal(result.status, 401, `${method} ${path} ${auth}`);
    }
  }
  assert.equal(db.ids('users').length, 0);
});

test('new accounts are pending, and pending or rejected accounts reach nothing', async () => {
  const fresh = token('fresh');
  const me = await call('GET', '/me', fresh);
  assert.deepEqual([me.data.status, me.data.role], ['PENDING', null]);
  const rejected = person('no', null, [], 'REJECTED');
  for (const [auth, code] of [[fresh, 'ACCOUNT_PENDING'], [rejected, 'ACCOUNT_REJECTED']] as const) {
    for (const [method, path] of PROTECTED) {
      const result = await call(method, path, auth, bodyFor(method, path));
      assert.deepEqual([result.status, result.code], [403, code], `${method} ${path}`);
    }
  }
  assert.equal(db.docs.get('alerts/a-north')?.['status'], 'active');
});

test('the Super Admin is bootstrapped once, only for the verified configured address', async () => {
  const { signIn } = require('../src/modules/auth/users') as typeof import('../src/modules/auth/users');
  const identity = (uid: string, email: string, emailVerified = true) => ({ uid, email, emailVerified, name: uid });

  assert.equal((await signIn(identity('u0', BOOTSTRAP, false))).status, 'PENDING');
  assert.equal((await signIn(identity('other', 'other@example.test'))).status, 'PENDING');
  // A client cannot claim the address: only the token's email counts.
  const claimed = await call('GET', `/me?email=${BOOTSTRAP}`, token('claimer'));
  assert.equal(claimed.data.status, 'PENDING');

  const [first, second] = await Promise.all([
    signIn(identity('u1', 'Boss@Example.test')),
    signIn(identity('u2', BOOTSTRAP)),
  ]);
  assert.deepEqual(
    [first.role, second.role].filter((role) => role === 'SUPER_ADMIN').length,
    1,
  );
  assert.equal((await signIn(identity('u3', BOOTSTRAP))).status, 'PENDING');
  assert.equal(db.ids('users').filter((id) => db.docs.get(`users/${id}`)?.['role'] === 'SUPER_ADMIN').length, 1);
});

test('each role reaches only its own routes', async () => {
  const auth = {
    SUPER_ADMIN: person('sa', 'SUPER_ADMIN'),
    ADMIN: person('ad', 'ADMIN', ['north']),
    REGION_OFFICER: person('ro', 'REGION_OFFICER', ['north']),
    WORKER: person('wk', 'WORKER', ['north']),
    CITIZEN: person('cz', 'CITIZEN'),
  };
  const allowed: Record<keyof typeof auth, string> = {
    SUPER_ADMIN: 'view zone sensor alerts simulate users audit',
    ADMIN: 'view sensor alerts simulate users',
    REGION_OFFICER: 'view alerts',
    WORKER: '',
    CITIZEN: '',
  };
  const needs = ['view', 'view', 'view', 'view', 'view', 'alerts', 'zone', 'sensor', 'simulate', 'users', 'audit'];
  for (const [role, value] of Object.entries(auth)) {
    for (const [index, [method, path]] of PROTECTED.entries()) {
      const result = await call(method, path, value, bodyFor(method, path));
      const permitted = allowed[role as keyof typeof auth].split(' ').includes(needs[index]!);
      assert.equal(result.status !== 403, permitted, `${role} ${method} ${path} -> ${result.status} ${result.code}`);
    }
  }
});

test('a region sees and changes only its own zones', async () => {
  for (const auth of [person('ad', 'ADMIN', ['north']), person('ro', 'REGION_OFFICER', ['north'])]) {
    for (const path of ['/zones', '/sensors', '/alerts']) {
      const { data } = await call('GET', path, auth);
      assert.deepEqual(data.map((d: { id: string; zoneId?: string }) => d.zoneId ?? d.id), ['north'], path);
    }
    for (const path of ['/sensors', '/readings', '/alerts', '/detection-events']) {
      assert.equal((await call('GET', `${path}?zoneId=south`, auth)).status, 403, path);
    }
    for (const action of ['acknowledge', 'resolve']) {
      assert.equal((await call('PATCH', `/alerts/a-south/${action}`, auth)).status, 403);
    }
  }
  const admin = person('ad', 'ADMIN', ['north']);
  const sensor = { deviceId: 'x', name: 'x', zoneId: 'south', type: 'combined' };
  assert.equal((await call('POST', '/sensors', admin, sensor)).status, 403);
  assert.equal((await call('POST', '/sensors/readings', admin, reading('s-south'))).status, 403);
  assert.equal(db.docs.get('alerts/a-south')?.['status'], 'active');
  assert.equal(db.ids('readings').length, 0);
  assert.equal((await call('PATCH', '/alerts/a-north/acknowledge', admin)).status, 200);
});

test('nobody approves or promotes themselves, and Admins stay inside their limits', async () => {
  const boss = person('sa', 'SUPER_ADMIN');
  const admin = person('ad', 'ADMIN', ['north']);
  const officer = person('ro', 'REGION_OFFICER', ['north']);
  person('other-admin', 'ADMIN', ['north']);
  person('south-worker', 'WORKER', ['south']);
  person('turned-down', null, [], 'REJECTED');
  const pending = token('new');
  await call('GET', '/me', pending);
  const set = (auth: string, uid: string, role: string, zoneIds: string[] = ['north']) =>
    call('PATCH', `/users/${uid}/access`, auth, { status: 'APPROVED', role, zoneIds });

  const refused = [
    set(pending, 'new', 'CITIZEN'),
    set(officer, 'new', 'WORKER'),
    set(admin, 'ad', 'ADMIN'),
    set(boss, 'sa', 'ADMIN'),
    set(admin, 'new', 'ADMIN'),
    set(admin, 'new', 'SUPER_ADMIN'),
    set(boss, 'new', 'SUPER_ADMIN'),
    set(admin, 'new', 'WORKER', ['south']),
    set(admin, 'other-admin', 'WORKER'),
    set(admin, 'south-worker', 'WORKER'),
    set(admin, 'sa', 'CITIZEN'),
    set(admin, 'turned-down', 'CITIZEN'),
  ];
  for (const [index, result] of (await Promise.all(refused)).entries()) {
    assert.equal(result.status, 403, `case ${index}`);
  }
  assert.equal(db.docs.get('users/new')?.['status'], 'PENDING');
  assert.equal(db.ids('auditLogs').length, 0);
  // Client-supplied fields beyond the access change are rejected.
  const extra = { status: 'APPROVED', role: 'CITIZEN', email: BOOTSTRAP };
  assert.equal((await call('PATCH', '/users/new/access', admin, extra)).status, 400);
  assert.equal((await set(admin, 'new', 'WORKER', [])).status, 400);
  assert.equal((await set(admin, 'new', 'WORKER', ['nowhere'])).status, 403);

  const listed = (await call('GET', '/users', admin)).data.map((u: { uid: string }) => u.uid).sort();
  assert.deepEqual(listed, ['new', 'ro', 'turned-down']);

  assert.equal((await set(admin, 'new', 'WORKER')).status, 200);
  assert.equal(db.docs.get('users/new')?.['role'], 'WORKER');
  assert.equal(db.ids('auditLogs').length, 1);
  assert.equal((await call('GET', '/audit', admin)).status, 403);
  assert.equal((await call('GET', '/audit', boss)).data.length, 1);
});

test('a device key posts readings and does nothing else', async () => {
  const key = { 'x-device-key': DEVICE_KEY };
  assert.equal((await call('POST', '/sensors/readings', undefined, reading('s-south'), key)).status, 201);
  const wrong = { 'x-device-key': `${DEVICE_KEY.slice(0, -1)}0` };
  assert.equal((await call('POST', '/sensors/readings', undefined, reading('s-south'), wrong)).status, 401);
  for (const [method, path] of PROTECTED.filter(([, path]) => path !== '/sensors/readings')) {
    assert.equal((await call(method, path, undefined, bodyFor(method, path), key)).status, 401, path);
  }
});

const report = (auth: string, zoneId: string) =>
  call('POST', '/complaints', auth, {
    category: 'leak',
    description: 'Water is pouring from the road',
    location: 'Near the market gate',
    zoneId,
  });
const act = (auth: string, id: string, action: string, extra: object = {}) =>
  call('PATCH', `/complaints/${id}`, auth, { action, ...extra });

test('complaints: own for citizens, region for officers, assigned for workers', async () => {
  const citizen = person('cz', 'CITIZEN');
  const neighbour = person('cz2', 'CITIZEN');
  const officer = person('ro', 'REGION_OFFICER', ['north']);
  const outsider = person('ro2', 'REGION_OFFICER', ['south']);
  const worker = person('wk', 'WORKER', ['north']);
  const otherWorker = person('wk2', 'WORKER', ['north']);
  person('wk-south', 'WORKER', ['south']);
  const list = async (auth: string) => (await call('GET', '/complaints', auth)).data;

  const id = (await report(citizen, 'north')).data.id as string;
  assert.equal((await list(citizen)).length, 1);
  assert.equal((await list(neighbour)).length, 0);
  assert.equal((await list(outsider)).length, 0);
  assert.equal((await list(worker)).length, 0);
  assert.equal((await act(outsider, id, 'assign', { workerUid: 'wk-south' })).status, 403);
  assert.equal((await act(officer, id, 'assign', { workerUid: 'wk-south' })).status, 400);
  assert.equal((await act(officer, id, 'assign', { workerUid: 'cz' })).status, 400);
  assert.equal((await act(citizen, id, 'assign', { workerUid: 'wk' })).status, 403);
  assert.equal((await act(officer, id, 'assign', { workerUid: 'wk', priority: 'high' })).status, 200);
  assert.equal((await list(worker)).length, 1);
  assert.equal((await list(otherWorker)).length, 0);

  assert.equal((await act(otherWorker, id, 'accept')).status, 403);
  assert.equal((await act(worker, id, 'complete', { note: 'x' })).status, 409);
  assert.equal((await act(worker, id, 'accept')).status, 200);
  assert.equal((await act(worker, id, 'start')).status, 200);
  assert.equal((await act(worker, id, 'complete')).status, 400);
  assert.equal((await act(worker, id, 'complete', { note: 'Replaced the joint' })).status, 200);
  assert.equal((await act(worker, id, 'verify')).status, 403);
  assert.equal((await act(officer, id, 'verify')).data.status, 'verified');

  const [seen] = await list(citizen);
  assert.equal(seen.status, 'verified');
  assert.equal(seen.workerUid, null);
  assert.ok(!JSON.stringify(seen).includes('Replaced the joint'));
  assert.equal((await list(officer))[0].updates.at(-2).note, 'Replaced the joint');
  assert.deepEqual((await call('GET', '/workers', officer)).data.map((w: { uid: string }) => w.uid).sort(), ['wk', 'wk2']);
  for (const auth of [citizen, worker]) assert.equal((await call('GET', '/workers', auth)).status, 403);
  const areas = (await call('GET', '/areas', citizen)).data;
  assert.deepEqual(Object.keys(areas[0]).sort(), ['id', 'name']);
});

test('tickets: every role can raise one and sees what they raised', async () => {
  for (const role of ['CITIZEN', 'WORKER', 'REGION_OFFICER', 'ADMIN', 'SUPER_ADMIN'] as const) {
    const auth = person('tk-' + role, role, ['north']);
    // South is outside this person's region: raising there is allowed and stays visible to them.
    const made = await report(auth, 'south');
    assert.equal(made.status, 201, role);
    assert.equal(made.data.updates[0].byRole, role);
    const list = (await call('GET', '/complaints', auth)).data as { id: string }[];
    assert.ok(list.some((c) => c.id === made.data.id), role);
  }
});

test('pending accounts cannot use complaints', async () => {
  const fresh = token('fresh');
  for (const path of ['/complaints', '/areas', '/workers']) {
    assert.equal((await call('GET', path, fresh)).code, 'ACCOUNT_PENDING');
  }
  assert.equal((await report(fresh, 'north')).status, 403);
});
