import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServerWithEnv, type TestServer } from './server';

let server!: TestServer;

before(async () => {
  server = await startServerWithEnv({
    NODE_ENV: 'test',
    RATE_LIMIT_MAX: '1000',
    WRITE_RATE_LIMIT_MAX: '1000',
  });
});

after(async () => {
  await server.close();
});

test('malformed JSON returns 400 INVALID_JSON envelope', async () => {
  const res = await fetch(`${server.baseUrl}/api/zones`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{bad json',
  });
  assert.equal(res.status, 400);

  const body = (await res.json()) as { error: { code: string; message: string } };
  assert.equal(body.error.code, 'INVALID_JSON');
  assert.equal(typeof body.error.message, 'string');
  assert.ok(!JSON.stringify(body).includes('stack'));
});

test('oversized JSON returns 413 PAYLOAD_TOO_LARGE envelope', async () => {
  const res = await fetch(`${server.baseUrl}/api/zones`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'x'.repeat(150_000) }),
  });
  assert.equal(res.status, 413);

  const body = (await res.json()) as { error: { code: string; message: string } };
  assert.equal(body.error.code, 'PAYLOAD_TOO_LARGE');
  assert.equal(typeof body.error.message, 'string');
});
