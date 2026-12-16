import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, type TestServer } from './helpers';
import { createZoneSchema } from '../src/modules/zones/schema';
import { createSensorSchema } from '../src/modules/sensors/schema';

let server!: TestServer;

before(async () => {
  server = await startTestServer();
});

after(async () => {
  await server.close();
});

test('POST /api/zones with empty body returns VALIDATION_ERROR (400)', async () => {
  const res = await fetch(`${server.baseUrl}/api/zones`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 400);

  const body = (await res.json()) as { error: { code: string; details: unknown } };
  assert.equal(body.error.code, 'VALIDATION_ERROR');
  assert.ok(Array.isArray(body.error.details));
});

test('POST /api/sensors missing zoneId returns VALIDATION_ERROR (400)', async () => {
  const res = await fetch(`${server.baseUrl}/api/sensors`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'D1', name: 'Inlet', type: 'flow' }),
  });
  assert.equal(res.status, 400);

  const body = (await res.json()) as { error: { code: string } };
  assert.equal(body.error.code, 'VALIDATION_ERROR');
});

test('createZoneSchema applies the default status', () => {
  const parsed = createZoneSchema.parse({
    name: 'North Main',
    expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
    expectedPressure: { min: 1, max: 4, unit: 'bar' },
  });
  assert.equal(parsed.status, 'active');
});

test('createZoneSchema rejects flow min >= max', () => {
  const result = createZoneSchema.safeParse({
    name: 'Bad Zone',
    expectedFlowRate: { min: 50, max: 50, unit: 'L/min' },
    expectedPressure: { min: 1, max: 4, unit: 'bar' },
  });
  assert.equal(result.success, false);
});

test('createSensorSchema rejects unknown fields (strict object)', () => {
  const result = createSensorSchema.safeParse({
    deviceId: 'D1',
    name: 'Inlet',
    zoneId: 'zone-1',
    type: 'flow',
    unexpected: true,
  });
  assert.equal(result.success, false);
});
