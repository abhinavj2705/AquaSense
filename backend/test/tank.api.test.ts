import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DemoFirestore } from './support/demoFirestore';
import { ingestReading } from '../src/modules/readings/service';

test('a blockage with continued inflow raises one alert and escalates it', async () => {
  const fake = new DemoFirestore();
  fake.seed('pipelineZones/z1', {
    name: 'Tank zone',
    expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
    expectedPressure: { min: 1, max: 4, unit: 'bar' },
    status: 'active',
  });
  fake.seed('sensors/s1', { deviceId: 'T-1', name: 'Tank', zoneId: 'z1', type: 'combined', tank: { warningPct: 70, criticalPct: 85, emergencyPct: 95 } });
  const db = fake as never;
  let n = 0;
  const send = (tankLevelPct: number, downstreamFlowRate: number) =>
    ingestReading(
      { deviceId: 'T-1', flowRate: 20, pressure: 3, tankLevelPct, downstreamFlowRate, clientReadingId: `r${(n += 1)}` },
      { db, nowMs: 1_000_000 + n * 1000 },
    );
  const alerts = async () =>
    (await fake.collection('alerts').get()).docs.map((d) => d.data());

  for (const level of [40, 41]) assert.equal((await send(level, 4)).alertCreated, false);
  const third = await send(42, 4);
  assert.equal(third.alertCreated, true);
  assert.deepEqual((await alerts()).map((a) => [a!['kind'], a!['severity']]), [['suspected_blockage', 'warning']]);
  for (const level of [96, 97, 98]) await send(level, 4);
  assert.deepEqual((await alerts()).map((a) => [a!['kind'], a!['severity']]), [['overflow_risk', 'emergency']]);
  // Recovery: the level falls, no new alert, and the record stays for the operator.
  for (const level of [50, 45, 40]) assert.equal((await send(level, 20)).alertCreated, false);
  assert.equal((await alerts()).length, 1);
});
