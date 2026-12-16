/**
 * Stage 3.2.2 (F03): a malformed stored zone must fail ingestion. Real routes and
 * readings service over the unit FakeFirestore: SIMULATED, not real Firestore.
 */
import './support/highRateLimits';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Firestore } from 'firebase-admin/firestore';
import { ingestReading, listReadings } from '../src/modules/readings/service';
import { startTestServer } from './helpers';
import { FakeFirestore } from './support/fakeFirestore';

const flow = { min: 10, max: 50, unit: 'L/min' };
const pressure = { min: 1, max: 4, unit: 'bar' };
const valid = { name: 'Zone', status: 'active', expectedFlowRate: flow, expectedPressure: pressure };

function world(zone: Record<string, unknown> = valid) {
  const fake = new FakeFirestore();
  fake.seed('sensors/s', { deviceId: 'd', zoneId: 'z', zoneName: 'Zone' });
  fake.seed('pipelineZones/z', zone);
  const db = fake as unknown as Firestore;
  let n = 0;
  const send = (flowRate: number, clientReadingId = `r${(n += 1)}`) =>
    ingestReading({ sensorId: 's', flowRate, pressure: 3, clientReadingId }, { db });
  return { fake, db, send };
}

const range = (base: object, patch: Record<string, unknown>) => ({ ...base, ...patch });

/** `undefined` patches stand for a missing field. */
const badZones: Record<string, Record<string, unknown>> = {
  'missing expectedFlowRate': { expectedFlowRate: undefined },
  'missing expectedPressure': { expectedPressure: undefined },
  'null expectedFlowRate': { expectedFlowRate: null },
  'missing name': { name: undefined },
  'blank name': { name: '  ' },
  'numeric name': { name: 7 },
  'missing status': { status: undefined },
  'unknown status': { status: 'retired' },
};
for (const [field, base] of [['expectedFlowRate', flow], ['expectedPressure', pressure]] as const) {
  const bad: Record<string, Record<string, unknown>> = {
    'missing min': { min: undefined },
    'missing max': { max: undefined },
    'string min': { min: '1' },
    'string max': { max: '50' },
    'NaN min': { min: Number.NaN },
    'NaN max': { max: Number.NaN },
    'infinite min': { min: Number.NEGATIVE_INFINITY },
    'infinite max': { max: Number.POSITIVE_INFINITY },
    'negative min': { min: -1 },
    'inverted range': { min: base.max, max: base.min },
    'equal min and max': { min: base.max },
    'missing unit': { unit: undefined },
    'wrong unit': { unit: 'psi' },
  };
  for (const [label, patch] of Object.entries(bad)) {
    badZones[`${field}: ${label}`] = { [field]: range(base, patch) };
  }
}

const invalid = { statusCode: 500, code: 'INVALID_ZONE_CONFIGURATION' };

for (const [label, patch] of Object.entries(badZones)) {
  test(`${label}: rejected with zero writes`, async () => {
    const w = world({ ...valid, ...patch });
    const before = [...w.fake.docs.entries()];
    await assert.rejects(() => w.send(999_999), invalid);
    assert.deepEqual([...w.fake.docs.entries()], before);
  });
}

test('a zone that breaks mid-episode writes nothing, and detection resumes once fixed', async () => {
  const w = world();
  await w.send(90);
  await w.send(90);
  w.fake.seed('pipelineZones/z', { ...valid, expectedFlowRate: {} });
  const before = [...w.fake.docs.entries()];
  await assert.rejects(() => w.send(90), invalid);
  assert.deepEqual([...w.fake.docs.entries()], before);
  w.fake.seed('pipelineZones/z', valid);
  assert.equal((await w.send(90)).alertCreated, true);
});

test('a retry of a stored reading still returns it, since no detection runs', async () => {
  const w = world();
  await w.send(20, 'once');
  w.fake.seed('pipelineZones/z', {});
  const before = [...w.fake.docs.entries()];
  assert.equal((await w.send(20, 'once')).duplicate, true);
  assert.deepEqual([...w.fake.docs.entries()], before);
});

test('valid zones still work, including extra fields and a zero minimum', async () => {
  for (const zone of [
    valid,
    { ...valid, status: 'maintenance', description: null, extra: 1 },
    { ...valid, expectedFlowRate: { ...flow, min: 0, note: 'night' } },
  ]) {
    const result = await world(zone).send(90);
    assert.equal(result.detection?.anomalous, true);
    assert.deepEqual(result.detection?.thresholds, { flowHigh: 50, pressureLow: 1 });
  }
});

test('HTTP: the error envelope is safe and nothing is written', async () => {
  const w = world({ ...valid, expectedFlowRate: { ...flow, max: 'secret-value' } });
  const server = await startTestServer({
    readings: {
      ingest: (input) => ingestReading(input, { db: w.db }),
      list: (params) => listReadings(params, w.db),
    },
  });
  try {
    const before = [...w.fake.docs.entries()];
    const res = await fetch(`${server.baseUrl}/api/sensors/readings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sensorId: 's', flowRate: 90, pressure: 3, clientReadingId: 'h1' }),
    });
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), {
      error: {
        code: 'INVALID_ZONE_CONFIGURATION',
        message: 'The pipeline zone configuration is invalid',
      },
    });
    assert.deepEqual([...w.fake.docs.entries()], before);
  } finally {
    await server.close();
  }
});
