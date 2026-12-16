/**
 * Stage 3.2 F04: reusing a clientReadingId for a different measurement must not
 * pass as a retry. Real service over the unit FakeFirestore: SIMULATED.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Firestore } from 'firebase-admin/firestore';
import { ingestReading } from '../src/modules/readings/service';
import { readingDocumentId } from '../src/modules/readings/ids';
import { FakeFirestore } from './support/fakeFirestore';

const AT = '2026-12-16T10:00:00.000Z';
const first = { sensorId: 's', flowRate: 20, pressure: 3, recordedAt: AT, clientReadingId: 'seq-1' };
const conflict = { statusCode: 409, code: 'CLIENT_READING_ID_CONFLICT' };

function world() {
  const fake = new FakeFirestore();
  fake.seed('sensors/s', { deviceId: 'd', zoneId: 'z', zoneName: 'Zone' });
  fake.seed('pipelineZones/z', {
    name: 'Zone',
    status: 'active',
    expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
    expectedPressure: { min: 1, max: 4, unit: 'bar' },
  });
  const send = (input: Parameters<typeof ingestReading>[0]) =>
    ingestReading(input, { db: fake as unknown as Firestore, nowMs: Date.parse(AT) + 1000 });
  return { fake, send };
}

test('an identical retry is a duplicate, however the sensor and time are written', async () => {
  const w = world();
  await w.send(first);
  const before = [...w.fake.docs.entries()];
  const { sensorId: _, ...rest } = first;
  for (const retry of [first, { ...rest, deviceId: 'd' }, { ...first, recordedAt: '2026-12-16T15:30:00+05:30' }]) {
    assert.equal((await w.send(retry)).duplicate, true);
  }
  assert.deepEqual([...w.fake.docs.entries()], before);
});

for (const [label, change] of Object.entries({
  'flow rate': { flowRate: 90 },
  pressure: { pressure: 2 },
  'recorded time': { recordedAt: '2026-12-16T10:00:00.001Z' },
  'omitted recorded time': { recordedAt: undefined },
})) {
  test(`a different ${label} is rejected with zero writes`, async () => {
    const w = world();
    await w.send(first);
    const before = [...w.fake.docs.entries()];
    await assert.rejects(() => w.send({ ...first, ...change }), conflict);
    assert.deepEqual([...w.fake.docs.entries()], before);
  });
}

test('adding a recorded time to a reading stored without one is rejected', async () => {
  const w = world();
  await w.send({ ...first, recordedAt: undefined });
  assert.equal((await w.send({ ...first, recordedAt: undefined })).duplicate, true);
  await assert.rejects(() => w.send(first), conflict);
});

test('a concurrent insert with different values is rejected too (simulated race)', async () => {
  const winner = world();
  await winner.send(first);
  const path = `readings/${readingDocumentId('s', 'seq-1')}`;
  const stored = winner.fake.docs.get(path) as Record<string, unknown>;

  const w = world();
  w.fake.beforeNextCommit = () => w.fake.seed(path, stored);
  await assert.rejects(() => w.send({ ...first, flowRate: 90 }), conflict);
  assert.equal(w.fake.ids('detectionStates').length, 0);
});
