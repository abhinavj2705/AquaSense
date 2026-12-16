import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServerWithEnv, type TestServer } from './server';

let server!: TestServer;

before(async () => {
  server = await startServerWithEnv({
    NODE_ENV: 'test',
    RATE_LIMIT_MAX: '1000',
  });
});

after(async () => {
  await server.close();
});

test('liveness endpoint stays up without Firebase credentials', async () => {
  const res = await fetch(`${server.baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { data: { status: string; firebase: string } };
  assert.equal(body.data.status, 'ok');
  assert.equal(body.data.firebase, 'degraded');
});

test('readiness returns 503 when Firestore is unavailable', async () => {
  const res = await fetch(`${server.baseUrl}/api/health/ready`);
  assert.equal(res.status, 503);

  const body = (await res.json()) as { error: { code: string; message: string } };
  assert.equal(body.error.code, 'SERVICE_UNAVAILABLE');
  assert.equal(typeof body.error.message, 'string');
  // No internal detail leak.
  const serialized = JSON.stringify(body);
  assert.ok(!serialized.includes('stack'));
  assert.ok(!serialized.includes('private_key'));
});
