/** Attachment validation and access, with an in-memory store and no network. */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DemoFirestore, useAsFirebase } from './support/demoFirestore';

Object.assign(process.env, { RATE_LIMIT_MAX: '100000', WRITE_RATE_LIMIT_MAX: '100000' });
const db = new DemoFirestore();
useAsFirebase(db);

const objects = new Map<string, Buffer>();
let server: Server;
let unconfigured: Server;
let base: string;
let bare: string;

const listen = async (files: import('../src/lib/fileStore').FileStore | null) => {
  const { createApp } = require('../src/app') as typeof import('../src/app');
  const app = createApp({
    files,
    verifyToken: async (uid) => ({ uid, email: `${uid}@example.test`, emailVerified: true, name: uid }),
  });
  return new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
};
const url = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}/api`;

before(async () => {
  server = await listen({
    put: async (key, body) => void objects.set(key, body),
    get: async (key) => objects.get(key)!,
  });
  unconfigured = await listen(null);
  base = url(server);
  bare = url(unconfigured);
});
after(() => {
  server.close();
  unconfigured.close();
});

beforeEach(() => {
  db.docs.clear();
  objects.clear();
  const user = (uid: string, role: string, zoneIds: string[] = []) =>
    db.seed(`users/${uid}`, { email: `${uid}@example.test`, role, status: 'APPROVED', zoneIds });
  user('citizen', 'CITIZEN');
  user('neighbour', 'CITIZEN');
  user('officer', 'REGION_OFFICER', ['north']);
  user('outsider', 'REGION_OFFICER', ['south']);
  user('worker', 'WORKER', ['north']);
  user('other', 'WORKER', ['north']);
  db.seed('complaints/c1', {
    citizenUid: 'citizen',
    zoneId: 'north',
    status: 'accepted',
    workerUid: 'worker',
    updates: [],
    createdAt: '2026-01-01T00:00:00Z',
  });
});

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const upload = (who: string, body: Buffer, root = base, type = 'image/jpeg') =>
  fetch(`${root}/complaints/c1/files`, {
    method: 'POST',
    headers: { authorization: `Bearer ${who}`, 'content-type': type },
    body: new Uint8Array(body),
  });
const download = (who: string, fileId: string) =>
  fetch(`${base}/complaints/c1/files/${fileId}`, { headers: { authorization: `Bearer ${who}` } });

test('only real images and PDFs within the size limit are stored', async () => {
  const lie = await upload('citizen', Buffer.from('<script>alert(1)</script>'));
  assert.equal(lie.status, 415);
  const huge = await upload('citizen', Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]));
  assert.equal(huge.status, 413);
  assert.equal(objects.size, 0);

  // A wrong label does not matter: the bytes decide.
  const ok = await upload('citizen', JPEG, base, 'application/octet-stream');
  assert.equal(ok.status, 201);
  const { data } = (await ok.json()) as { data: Record<string, unknown> };
  assert.equal(data['type'], 'image/jpeg');
  assert.equal('key' in data, false);
  assert.match([...objects.keys()][0]!, /^complaints\/c1\/[0-9a-f-]{36}\.jpg$/);
});

test('files are read and added only by people who may see the complaint', async () => {
  const mine = ((await (await upload('citizen', JPEG)).json()) as { data: { id: string } }).data.id;
  const repair = ((await (await upload('worker', JPEG)).json()) as { data: { id: string } }).data.id;

  for (const who of ['neighbour', 'outsider', 'other']) {
    assert.equal((await download(who, mine)).status, 404, who);
    assert.equal((await upload(who, JPEG)).status, 404, who);
  }
  assert.equal((await fetch(`${base}/complaints/c1/files/${mine}`)).status, 401);

  const got = await download('officer', mine);
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), JPEG);
  assert.match(got.headers.get('content-disposition')!, /^attachment/);
  assert.equal((await download('worker', repair)).status, 200);
  // Repair photos are internal.
  assert.equal((await download('citizen', repair)).status, 404);
  const listed = (await (
    await fetch(`${base}/complaints`, { headers: { authorization: 'Bearer citizen' } })
  ).json()) as { data: { files: { id: string }[] }[] };
  assert.deepEqual(listed.data[0]!.files.map((f) => f.id), [mine]);
});

test('closed complaints take no files, and without storage nothing is pretended', async () => {
  assert.equal((await upload('citizen', JPEG, bare)).status, 503);
  db.seed('complaints/c1', { ...db.docs.get('complaints/c1'), status: 'verified' });
  assert.equal((await upload('citizen', JPEG)).status, 409);
});

test('the R2 store signs requests to the private bucket and reports failures', async (t) => {
  const { createR2Store } = require('../src/lib/fileStore') as typeof import('../src/lib/fileStore');
  const seen: Request[] = [];
  let status = 200;
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    seen.push(request);
    return new Response('x', { status });
  });
  const store = createR2Store({
    endpoint: 'https://account.r2.example',
    bucket: 'bucket',
    accessKeyId: 'test-id',
    secretAccessKey: 'test-secret',
  });
  await store.put('complaints/c1/a.jpg', JPEG, 'image/jpeg');
  assert.equal(seen[0]!.url, 'https://account.r2.example/bucket/complaints/c1/a.jpg');
  assert.match(seen[0]!.headers.get('authorization')!, /^AWS4-HMAC-SHA256 Credential=test-id\//);
  assert.ok(!seen[0]!.headers.get('authorization')!.includes('test-secret'));
  status = 403;
  await assert.rejects(() => store.get('complaints/c1/a.jpg'), { code: 'STORAGE_ERROR' });
});
