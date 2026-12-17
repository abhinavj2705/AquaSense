import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DemoFirestore, useAsFirebase } from './support/demoFirestore';

const db = new DemoFirestore();
useAsFirebase(db);

test('demo data fills every screen with incidents decided by real detection', async () => {
  const { seedDemoData } = require('./support/demoData') as typeof import('./support/demoData');
  const zones = ['A', 'B', 'C', 'D'].map((name, i) => ({ id: `z${i}`, name }));
  for (const z of zones) {
    db.seed(`pipelineZones/${z.id}`, {
      name: z.name,
      expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
      expectedPressure: { min: 1, max: 4, unit: 'bar' },
      status: 'active',
    });
  }
  await seedDemoData(db, zones);
  const all = async (name: string) => (await db.collection(name).get()).docs.map((d) => d.data()!);
  assert.equal((await all('sensors')).length, 23);
  assert.ok((await all('readings')).length > 200);
  assert.ok((await all('complaints')).length >= 18);
  const alerts = await all('alerts');
  const open = alerts.filter((a) => a['status'] !== 'resolved').map((a) => `${a['deviceId']}:${a['kind']}:${a['status']}`);
  assert.deepEqual(open.sort(), ['B-04:suspected_blockage:active', 'C-02:suspected_leak:active', 'K-06:suspected_leak:acknowledged']);
  assert.equal(alerts.filter((a) => a['status'] === 'resolved').length, 5);
});
