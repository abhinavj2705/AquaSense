import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServerWithEnv, type TestServer } from './server';

let server: TestServer;

before(async () => {
  server = await startServerWithEnv({
    NODE_ENV: 'test',
    RATE_LIMIT_MAX: '1000',
    WRITE_RATE_LIMIT_MAX: '1',
  });
});

after(async () => {
  await server.close();
});

test('reading ingestion uses the stricter write limiter', async () => {
  const body = JSON.stringify({});

  const first = await fetch(`${server.baseUrl}/api/sensors/readings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
  assert.equal(first.status, 400, 'first write should reach validation');

  const second = await fetch(`${server.baseUrl}/api/sensors/readings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
  assert.equal(second.status, 429);

  const secondBody = (await second.json()) as { error: { code: string } };
  assert.equal(secondBody.error.code, 'RATE_LIMITED');
});
