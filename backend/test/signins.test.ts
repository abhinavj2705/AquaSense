/** One sign-in per authentication, readable only by a Super Admin. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DemoFirestore, useAsFirebase } from './support/demoFirestore';

Object.assign(process.env, { RATE_LIMIT_MAX: '100000' });
const db = new DemoFirestore();
useAsFirebase(db);

let server: Server;
let base: string;

before(async () => {
  const { createApp } = require('../src/app') as typeof import('../src/app');
  // Token "uid.authTime": a refreshed token keeps the authTime.
  const app = createApp({
    verifyToken: async (token) => {
      const [uid, authTime] = token.split('_') as [string, string];
      return { uid, email: `${uid}@example.test`, emailVerified: true, name: uid, authTime: Number(authTime) };
    },
  });
  server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  for (const [uid, role] of [['root', 'SUPER_ADMIN'], ['admin', 'ADMIN'], ['person', 'CITIZEN']] as const) {
    db.seed(`users/${uid}`, { email: `${uid}@example.test`, role, status: 'APPROVED', zoneIds: [] });
  }
});
after(() => server.close());

const get = (path: string, token: string) => fetch(base + path, { headers: { authorization: `Bearer ${token}` } });

test('token reuse and refresh do not count as another login', async () => {
  await Promise.all([get('/me', 'person_100'), get('/me', 'person_100'), get('/areas', 'person_100')]);
  await get('/me', 'person_100');
  assert.equal(db.ids('signInEvents').length, 1);
  await get('/me', 'person_200');
  await get('/me', 'person_100');
  assert.equal(db.ids('signInEvents').length, 2);

  const stored = JSON.stringify(db.ids('signInEvents').map((id) => db.docs.get(`signInEvents/${id}`)));
  assert.ok(!stored.includes('person_200') && !/token/i.test(stored));
});

test('only a Super Admin can read sign-ins', async () => {
  assert.equal((await get('/sign-ins', 'admin_300')).status, 403);
  assert.equal((await get('/sign-ins', 'person_300')).status, 403);
  const res = await get('/sign-ins', 'root_300');
  assert.equal(res.status, 200);
  const { data } = (await res.json()) as { data: { uid: string }[] };
  assert.ok(data.some((e) => e.uid === 'person'));
});

test('the network map is for operations roles only', async () => {
  assert.equal((await fetch(`${base}/network-map`)).status, 401);
  assert.equal((await get('/network-map', 'person_400')).status, 403);
  const res = await get('/network-map', 'root_400');
  assert.equal(res.status, 200);
  const { data } = (await res.json()) as { data: { markers: unknown[]; image: string } };
  assert.ok(data.markers.length > 20 && data.image.startsWith('data:image/jpeg'));
});

test('a JPEG loses its location block and nothing else', () => {
  const { stripJpegMetadata } = require('../src/modules/files/rules') as typeof import('../src/modules/files/rules');
  const segment = (marker: number, text: string) =>
    Buffer.concat([Buffer.from([0xff, marker, 0, text.length + 2]), Buffer.from(text)]);
  const head = Buffer.from([0xff, 0xd8]);
  const tail = Buffer.from([0xff, 0xda, 1, 2, 3, 0xff, 0xd9]);
  const clean = Buffer.concat([head, segment(0xe0, 'JFIF'), tail]);
  const tagged = Buffer.concat([head, segment(0xe0, 'JFIF'), segment(0xe1, 'Exif GPS'), tail]);
  assert.deepEqual(stripJpegMetadata(tagged), clean);
  const truncated = tagged.subarray(0, 12);
  assert.deepEqual(stripJpegMetadata(truncated), truncated);
});
