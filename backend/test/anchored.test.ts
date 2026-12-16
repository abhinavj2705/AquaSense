/**
 * Stage 3.1.5 anchored-reference baseline. Real readings service over the unit
 * FakeFirestore: SIMULATED, not a Firestore integration test.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Firestore } from 'firebase-admin/firestore';
import { ingestReading } from '../src/modules/readings/service';
import { listAlerts } from '../src/modules/alerts/service';
import { listDetectionEvents } from '../src/modules/detection-events/service';
import { isBaselineEligible } from '../src/modules/readings/detection';
import { FakeFirestore } from './support/fakeFirestore';

const HOUR = 3_600_000;
const MAX_AGE = 7 * 24 * HOUR;

function harness(zoneMax = 50) {
  const fake = new FakeFirestore();
  const zone = {
    name: 'Zone',
    status: 'active',
    expectedFlowRate: { min: 10, max: zoneMax, unit: 'L/min' },
    expectedPressure: { min: 1, max: 4, unit: 'bar' },
  };
  fake.seed('sensors/s', { deviceId: 'd', zoneId: 'z1', zoneName: 'Zone' });
  fake.seed('pipelineZones/z1', zone);
  fake.seed('pipelineZones/z2', zone);

  const h = {
    fake,
    now: Date.parse('2026-12-16T00:00:00Z'),
    next: 0,
    async send(
      flowRate: number,
      pressure = 3,
      clientReadingId?: string,
    ): ReturnType<typeof ingestReading> {
      h.now += 1_000;
      return ingestReading(
        { sensorId: 's', flowRate, pressure, clientReadingId: clientReadingId ?? `r${(h.next += 1)}` },
        { db: fake as unknown as Firestore, nowMs: h.now, cooldownMs: 60_000, baselineMaxAgeMs: MAX_AGE },
      );
    },
    async repeat(count: number, flowRate: number, pressure = 3): Promise<Awaited<ReturnType<typeof ingestReading>>[]> {
      const results: Awaited<ReturnType<typeof ingestReading>>[] = [];
      for (let i = 0; i < count; i += 1) results.push(await h.send(flowRate, pressure));
      return results;
    },
    state: () => fake.docs.get('detectionStates/s') as any,
    reference: () => (fake.docs.get('detectionStates/s') as any)?.reference ?? null,
  };
  return h;
}

/** Three normals at 20 L/min plus one more, which establishes the reference. */
async function established() {
  const h = harness();
  await h.repeat(4, 20);
  return h;
}

test('eligibility boundaries are inclusive for flow and pressure', () => {
  const reference = { flow: 20, pressure: 3 };
  assert.equal(isBaselineEligible(22.5, 3, reference), true);
  assert.equal(isBaselineEligible(22.5001, 3, reference), false);
  assert.equal(isBaselineEligible(20, 2.775, reference), true);
  assert.equal(isBaselineEligible(20, 2.7749, reference), false);
  assert.equal(isBaselineEligible(1000, 0, null), true);
});

test('the reference needs three samples, records its zone and time, and stays put', async () => {
  const h = harness();
  await h.repeat(3, 20);
  assert.equal(h.reference(), null);
  await h.send(20);
  const first = h.reference();
  assert.equal(first.flow, 20);
  assert.equal(first.pressure, 3);
  assert.equal(first.zoneId, 'z1');
  assert.equal(first.establishedAt.toMillis(), h.now);

  await h.repeat(12, 22);
  const later = h.reference();
  assert.equal(later.flow, 20);
  assert.equal(later.establishedAt.toMillis(), first.establishedAt.toMillis());
  assert.equal(later.lastQualifiedAt.toMillis(), h.now);
});

test('drift: three readings at 24.9 cannot hide a resumed leak at 30', async () => {
  const h = await established();
  await h.repeat(25, 40);
  for (const result of await h.repeat(3, 24.9)) {
    assert.equal(result.detection?.anomalous, false);
    assert.equal(result.detection?.baselineEligible, false);
  }
  const resumed = await h.send(30);
  assert.equal(resumed.detection?.anomalous, true);
  assert.equal(resumed.detection?.baseline.flow, 20);
  assert.equal(resumed.detection?.thresholds.flowHigh, 25);
  assert.equal(h.reference().flow, 20);
});

test('25 anomalies: one episode, one alert, none eligible', async () => {
  const h = await established();
  const results = await h.repeat(25, 40);
  assert.ok(results.every((r) => r.detection?.anomalous && !r.detection.baselineEligible));
  assert.equal(results.filter((r) => r.alertCreated).length, 1);
  assert.equal(h.fake.ids('alerts').length, 1);
  assert.equal(h.fake.ids('detectionEvents').length, 1);
});

for (const dips of [1, 2]) {
  test(`${dips} normal reading(s) then renewed anomalies are detected`, async () => {
    const h = await established();
    await h.repeat(25, 40);
    for (const result of await h.repeat(dips, 20)) assert.equal(result.detection?.streak, 0);
    const resumed = await h.repeat(3, 40);
    assert.deepEqual(resumed.map((r) => r.detection?.streak), [1, 2, 3]);
    assert.equal(resumed[0]?.detection?.thresholds.flowHigh, 25);
  });
}

test('in-band readings move the median, but never past the reference band', async () => {
  const h = await established();
  const moved = await h.repeat(12, 22);
  assert.equal(moved.at(-1)?.detection?.baseline.flow, 22);
  // Push as high as eligibility allows, for much longer than the sample window.
  for (const result of await h.repeat(60, 22.5)) assert.equal(result.detection?.baselineEligible, true);
  await h.repeat(40, 27);
  assert.equal((await h.send(28.2)).detection?.anomalous, true);
  assert.equal(h.reference().flow, 20);
});

test('low pressure outside the band is normal but not eligible', async () => {
  const h = await established();
  const low = await h.send(20, 2.6);
  assert.equal(low.detection?.anomalous, false);
  assert.equal(low.detection?.baselineEligible, false);
});

test('no expiry at exactly the maximum age', async () => {
  const h = await established();
  const before = h.reference();
  h.now += MAX_AGE - 1_000; // the next send lands exactly MAX_AGE after the last sample
  const result = await h.send(24.9);
  assert.equal(result.detection?.baselineEligible, false);
  assert.equal(h.reference().establishedAt.toMillis(), before.establishedAt.toMillis());
});

test('the reference expires after the maximum age and is relearned', async () => {
  const h = await established();
  h.now += MAX_AGE;
  const first = await h.send(24.9); // MAX_AGE + 1s after the last sample
  assert.equal(h.reference(), null);
  assert.equal(first.detection?.baseline.source, 'zone');
  assert.equal(first.detection?.baselineEligible, true);
  await h.repeat(3, 24.9);
  assert.equal(h.reference().flow, 24.9);
});

test('limitation: a borderline level held past the maximum age is learned', async () => {
  const h = await established();
  // Normal but out of band for a week: nothing qualifies.
  for (let day = 0; day < 8; day += 1) {
    h.now += 24 * HOUR;
    await h.send(24.9);
  }
  await h.repeat(4, 24.9);
  assert.equal(h.reference().flow, 24.9);
  assert.equal((await h.send(30)).detection?.anomalous, false);
});

/** A valid reference (20 L/min, 3 bar) with exactly `recent` samples inside the age limit. */
async function sparse(recent: number) {
  const h = await established();
  h.now += MAX_AGE - 60_000;
  await h.repeat(recent, 20); // keeps the reference alive
  h.now += 2 * 60_000; // the original samples are now too old
  return h;
}

for (const recent of [1, 2]) {
  test(`with ${recent} recent sample(s) the reference sets the limit`, async () => {
    const h = await sparse(recent);
    const leak = await h.send(30);
    assert.deepEqual(leak.detection?.baseline, {
      flow: 20,
      pressure: 3,
      samples: recent,
      source: 'anchored_reference',
    });
    assert.deepEqual(leak.detection?.thresholds, { flowHigh: 25, pressureLow: 2.55 });
    assert.equal(leak.detection?.anomalous, true);
    assert.equal(leak.detection?.baselineEligible, false);
  });
}

test('the reference also catches low pressure when samples are sparse', async () => {
  const h = await sparse(1);
  assert.deepEqual((await h.send(20, 2.5)).detection?.reasons, ['LOW_PRESSURE']);
});

test('a sparse-sample episode keeps its snapshot and raises one alert, reported correctly', async () => {
  const h = await sparse(1);
  const results = await h.repeat(5, 30);
  assert.ok(results.every((r) => r.detection?.baseline.source === 'anchored_reference'));
  assert.equal(results.filter((r) => r.alertCreated).length, 1);
  assert.equal(h.state().episode.baseline.source, 'anchored_reference');
  const db = h.fake as unknown as Firestore;
  const page = { limit: 10, cursor: null, sensorId: 's', zoneId: null, status: null };
  assert.equal((await listAlerts(page, db)).data[0]?.baseline.source, 'anchored_reference');
  assert.equal((await listDetectionEvents(page, db)).data[0]?.baseline.source, 'anchored_reference');
  const retry = await h.send(30, 3, results[0]?.reading.clientReadingId as string);
  assert.equal(retry.detection?.baseline.source, 'anchored_reference');
});

test('three recent samples use their median, not the reference', async () => {
  const h = await established();
  h.now += MAX_AGE - 60_000;
  await h.repeat(3, 22);
  h.now += 2 * 60_000; // only the three 22s are recent
  const result = await h.send(22);
  assert.equal(result.detection?.baseline.source, 'recent_normal');
  assert.equal(result.detection?.baseline.flow, 22);
  assert.equal(h.reference().flow, 20);
});

test('an expired reference is not used: the zone range applies', async () => {
  const h = await established();
  h.now += MAX_AGE;
  const result = await h.send(30);
  assert.equal(result.detection?.baseline.source, 'zone');
  assert.equal(result.detection?.anomalous, false);
});

test('a zone change drops the reference and the old zone samples', async () => {
  const h = await established();
  h.fake.seed('sensors/s', { deviceId: 'd', zoneId: 'z2', zoneName: 'Two' });
  const first = await h.send(30);
  assert.equal(h.reference(), null);
  assert.equal(first.detection?.baseline.source, 'zone');
  assert.equal(first.detection?.baseline.samples, 0);
  await h.repeat(3, 30);
  assert.equal(h.reference().zoneId, 'z2');
  assert.equal(h.reference().flow, 30);
});

test('duplicates change neither the reference nor the eligibility history', async () => {
  const h = await established();
  await h.send(22, 3, 'once');
  const snapshot = [...h.fake.docs.entries()];
  h.now += MAX_AGE * 2;
  assert.equal((await h.send(22, 3, 'once')).duplicate, true);
  assert.deepEqual([...h.fake.docs.entries()], snapshot);
});

test('concurrent ingestion (simulated: transactions are serialised) keeps one reference', async () => {
  const h = harness();
  await h.repeat(3, 20);
  const results = await Promise.all(Array.from({ length: 8 }, () => h.send(21)));
  assert.ok(results.every((r) => r.detection?.baselineEligible));
  assert.equal(h.reference().flow, 20);
  assert.equal(h.fake.ids('readings').length, 11);
});

test('a missing index fails ingestion and writes nothing', async () => {
  const h = await established();
  await h.repeat(25, 40);
  await h.send(20);
  const before = h.fake.docs.size;
  h.fake.failQueryOn = 'detection.baselineEligible';
  await assert.rejects(() => h.send(40), { statusCode: 500, code: 'INDEX_CONFIGURATION_REQUIRED' });
  assert.equal(h.fake.docs.size, before);
});

// Stage 3.2.1 (F02): a zone change starts detection afresh.

const Z1 = { min: 10, max: 50, unit: 'L/min' };

/** An alerting episode in z1, then the sensor moves to z2 (flow max `newMax`). */
async function movedMidEpisode(newMax = 50) {
  const h = await established();
  await h.repeat(3, 40);
  const alertId = h.fake.ids('alerts')[0] as string;
  const eventId = h.fake.ids('detectionEvents')[0] as string;
  const before = {
    alert: { ...h.fake.docs.get(`alerts/${alertId}`) },
    event: { ...h.fake.docs.get(`detectionEvents/${eventId}`) },
  };
  h.fake.seed('pipelineZones/z2', {
    name: 'Two',
    status: 'active',
    expectedFlowRate: { ...Z1, max: newMax },
    expectedPressure: { min: 1, max: 4, unit: 'bar' },
  });
  h.fake.seed('sensors/s', { deviceId: 'd', zoneId: 'z2', zoneName: 'Two' });
  return { h, alertId, eventId, before };
}

test('zone change: streak, episode, reference and alert linkage are not reused', async () => {
  const { h } = await movedMidEpisode();
  const first = await h.send(60);
  assert.equal(first.detection?.streak, 1);
  assert.equal(first.detectionEventId, null);
  assert.equal(first.alertId, null);
  assert.deepEqual(first.detection?.thresholds, { flowHigh: 50, pressureLow: 1 });
  const state = h.state();
  assert.equal(state.zoneId, 'z2');
  assert.equal(state.reference, null);
  assert.equal(state.lastEventId, null);
  assert.equal(state.lastEventAlertId, null);
  assert.equal(state.activeAlertId, null);
  assert.equal(state.lastAlertAt, null);
});

for (const [newMax, flow, anomalous] of [[80, 60, false], [15, 20, true]] as const) {
  test(`zone change: the new limit of ${newMax} applies to the first reading`, async () => {
    const { h } = await movedMidEpisode(newMax);
    const first = await h.send(flow);
    assert.equal(first.detection?.thresholds.flowHigh, newMax);
    assert.equal(first.detection?.anomalous, anomalous);
  });
}

test('zone change: the new zone builds its own baseline and reference', async () => {
  const { h } = await movedMidEpisode();
  const results = await h.repeat(4, 30);
  assert.deepEqual(results.map((r) => r.detection?.baseline.samples), [0, 1, 2, 3]);
  assert.equal(results[3]?.detection?.baseline.flow, 30);
  assert.equal(h.reference().zoneId, 'z2');
  assert.equal(h.reference().flow, 30);
});

for (const status of ['active', 'acknowledged']) {
  test(`zone change: an ${status} old-zone alert does not suppress the new zone`, async () => {
    const { h, alertId, eventId, before } = await movedMidEpisode();
    const old = { ...before.alert, status };
    h.fake.seed(`alerts/${alertId}`, old);
    // One second apart, so the old alert is also inside the cooldown.
    const results = await h.repeat(3, 60);
    assert.equal(results[2]?.alertCreated, true);
    assert.notEqual(results[2]?.alertId, alertId);
    assert.equal((h.fake.docs.get(`alerts/${results[2]?.alertId}`) as any).zoneId, 'z2');
    assert.deepEqual(h.fake.docs.get(`alerts/${alertId}`), old);
    assert.deepEqual(h.fake.docs.get(`detectionEvents/${eventId}`), before.event);
  });
}

test('same zone: state carries on and a new episode stays suppressed', async () => {
  const h = await established();
  await h.repeat(3, 40);
  const next = await h.send(40);
  assert.equal(next.detection?.streak, 4);
  assert.equal(next.alertCreated, false);
  await h.send(20);
  const again = await h.repeat(3, 40);
  assert.equal(again[2]?.alertSuppressedReason, 'active_alert');
  assert.equal(h.fake.ids('alerts').length, 1);
  assert.equal(h.reference().zoneId, 'z1');
});

test('zone change: duplicates leave the state untouched, before and after the move', async () => {
  const { h } = await movedMidEpisode();
  const oldId = h.state().lastReadingId;
  const oldClientId = (h.fake.docs.get(`readings/${oldId}`) as any).clientReadingId;
  let snapshot = [...h.fake.docs.entries()];
  assert.equal((await h.send(40, 3, oldClientId)).duplicate, true);
  assert.deepEqual([...h.fake.docs.entries()], snapshot);

  await h.send(60, 3, 'moved');
  snapshot = [...h.fake.docs.entries()];
  assert.equal((await h.send(60, 3, 'moved')).duplicate, true);
  assert.deepEqual([...h.fake.docs.entries()], snapshot);
});

test('zone change under concurrency (simulated: serialised) adds one event and one alert', async () => {
  const { h } = await movedMidEpisode();
  const results = await Promise.all(Array.from({ length: 8 }, () => h.send(60)));
  assert.equal(results.filter((r) => r.eventCreated).length, 1);
  assert.equal(results.filter((r) => r.alertCreated).length, 1);
  assert.equal(h.fake.ids('detectionEvents').length, 2);
  assert.equal(h.fake.ids('alerts').length, 2);
});
