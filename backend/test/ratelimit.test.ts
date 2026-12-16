import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServerWithEnv, type TestServer } from './server';

let server!: TestServer;

before(async () => {
  server = await startServerWithEnv({
    NODE_ENV: 'test',
    RATE_LIMIT_MAX: '1',
    WRITE_RATE_LIMIT_MAX: '1000',
  });
});

after(async () => {
  await server.close();
});

test('health probes are exempt from the API rate limiter', async () => {
  for (let i = 0; i < 5; i += 1) {
    const res = await fetch(`${server.baseUrl}/api/health`);
    assert.equal(res.status, 200, `health request ${i + 1} should not be rate limited`);
  }
});

test('API limiter returns the standard 429 envelope', async () => {
  // First request consumes the single allowed slot (may 500 without Firebase).
  await fetch(`${server.baseUrl}/api/zones`);
  const res = await fetch(`${server.baseUrl}/api/zones`);
  assert.equal(res.status, 429);

  const body = (await res.json()) as { error: { code: string; message: string } };
  assert.equal(body.error.code, 'RATE_LIMITED');
  assert.equal(typeof body.error.message, 'string');
});
