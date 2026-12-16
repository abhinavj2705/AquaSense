import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, type TestServer } from './helpers';

let server!: TestServer;

before(async () => {
  server = await startTestServer();
});

after(async () => {
  await server.close();
});

test('GET /api/health returns the success envelope', async () => {
  const res = await fetch(`${server.baseUrl}/api/health`);
  assert.equal(res.status, 200);

  const body = (await res.json()) as {
    data: { status: string; uptime: number; timestamp: string; firebase: string };
  };
  assert.equal(body.data.status, 'ok');
  assert.equal(typeof body.data.uptime, 'number');
  assert.ok(!Number.isNaN(Date.parse(body.data.timestamp)), 'timestamp should be ISO-8601');
  assert.ok(['ok', 'degraded'].includes(body.data.firebase));
});

test('unknown route returns the NOT_FOUND envelope', async () => {
  const res = await fetch(`${server.baseUrl}/api/does-not-exist`);
  assert.equal(res.status, 404);

  const body = (await res.json()) as { error: { code: string; message: string } };
  assert.equal(body.error.code, 'NOT_FOUND');
  assert.match(body.error.message, /not found/i);
});
