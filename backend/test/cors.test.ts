import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServerWithEnv, type TestServer } from './server';

let server!: TestServer;

before(async () => {
  server = await startServerWithEnv({
    NODE_ENV: 'test',
    CORS_ORIGINS: 'https://allowed.example',
    RATE_LIMIT_MAX: '1000',
    WRITE_RATE_LIMIT_MAX: '1000',
  });
});

after(async () => {
  await server.close();
});

test('allowed origin receives Access-Control-Allow-Origin', async () => {
  const res = await fetch(`${server.baseUrl}/api/health`, {
    headers: { Origin: 'https://allowed.example' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://allowed.example');
});

test('disallowed origin receives no Access-Control-Allow-Origin', async () => {
  const res = await fetch(`${server.baseUrl}/api/health`, {
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('requests without an Origin header still work', async () => {
  const res = await fetch(`${server.baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});
