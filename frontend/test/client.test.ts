import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../src/shared/api/client.ts';
import { formatAge, niceMax, pageCount } from '../src/shared/lib/format.ts';

function client(status: number, body: string) {
  const calls: { url: string; method?: string }[] = [];
  const api = createClient('http://x/', async (url, init) => {
    calls.push({ url: String(url), method: init?.method });
    return new Response(body, { status });
  });
  return { api, calls };
}

test('builds URLs, drops empty parameters and returns the envelope', async () => {
  const { api, calls } = client(200, '{"data":[],"meta":{"nextCursor":null}}');
  assert.deepEqual(await api.alerts({ limit: 5, status: '', cursor: undefined }), {
    data: [],
    meta: { nextCursor: null },
  });
  await api.acknowledge('alt_1');
  assert.deepEqual(calls, [
    { url: 'http://x/api/alerts?limit=5', method: 'GET' },
    { url: 'http://x/api/alerts/alt_1/acknowledge', method: 'PATCH' },
  ]);
});

test('keeps the backend error code', async () => {
  const { api } = client(503, '{"error":{"code":"DATABASE_UNAVAILABLE","message":"nope"}}');
  await assert.rejects(() => api.zones(), { code: 'DATABASE_UNAVAILABLE', status: 503, message: 'nope' });
});

test('an empty or non-JSON response reads as an unreachable backend', async () => {
  for (const [status, body] of [[502, ''], [200, '<html></html>']] as const) {
    await assert.rejects(() => client(status, body).api.zones(), { code: 'BACKEND_UNREACHABLE' });
  }
  const offline = createClient('', async () => Promise.reject(new TypeError('fetch failed')));
  await assert.rejects(() => offline.zones(), { code: 'BACKEND_UNREACHABLE', status: 0 });
});

test('axis maximum and page counts', () => {
  assert.deepEqual([0, 3, 25, 90, 1000].map(niceMax), [1, 4, 40, 100, 1000]);
  assert.equal(pageCount({ data: [1, 2], meta: { nextCursor: 'a' } }), '2+');
});

test('creation posts JSON and surfaces field errors', async () => {
  let sent: RequestInit | undefined;
  const api = createClient('', async (_url, init) => {
    sent = init;
    return new Response(
      '{"error":{"code":"VALIDATION_ERROR","message":"Invalid request body","details":[{"path":["expectedFlowRate"],"message":"min must be less than max"}]}}',
      { status: 400 },
    );
  });
  await assert.rejects(
    () => api.createSensor({ deviceId: 'd', name: 'n', zoneId: 'z', type: 'flow' }),
    { code: 'VALIDATION_ERROR', details: ['expectedFlowRate: min must be less than max'] },
  );
  assert.equal(sent?.method, 'POST');
  assert.equal(sent?.body, '{"deviceId":"d","name":"n","zoneId":"z","type":"flow"}');
});

test('an unanswered write warns that it may have happened', async () => {
  const api = createClient('', async () => Promise.reject(new TypeError('timeout')));
  await assert.rejects(() => api.createSensor({ deviceId: 'd', name: 'n', zoneId: 'z', type: 'flow' }), {
    message: /Check the list before trying again/,
  });
});

test('ages', () => {
  const now = Date.parse('2026-12-16T12:00:00Z');
  assert.deepEqual(
    [null, '2026-12-16T11:59:30Z', '2026-12-16T11:30:00Z', '2026-12-16T09:00:00Z', '2026-12-13T12:00:00Z'].map((v) => formatAge(v, now)),
    ['Never', '30 s ago', '30 min ago', '3 h ago', '3 d ago'],
  );
});
