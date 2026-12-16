/**
 * End-to-end check of a RUNNING demo (npm run dev), through the frontend proxy.
 * It creates data, so it refuses to run against anything but the in-memory demo.
 */
import assert from 'node:assert/strict';
import { createClient } from '../frontend/src/shared/api/client.ts';

let token = null;
const api = createClient(process.env.SMOKE_URL || 'http://localhost:5173', undefined, async () => token);
const step = (name) => console.log(`ok  ${name}`);
const range = (min, max, unit) => ({ min, max, unit });

const ready = (await api.ready()).data;
if (ready.storage !== 'in-memory') {
  console.error('Refusing to run: this is not the in-memory demo, and the check writes data.');
  process.exit(1);
}
// A demo identity, issued only by the in-memory demo server.
await assert.rejects(() => api.zones(), { code: 'UNAUTHENTICATED' });
token = (await api.demoSignIn('super-admin')).data.token;
await api.health();
step('health, readiness, and sign-in required');

const stamp = Date.now();
const zone = (await api.createZone({
  name: `Smoke zone ${stamp}`,
  status: 'active',
  expectedFlowRate: range(10, 50, 'L/min'),
  expectedPressure: range(1, 4, 'bar'),
})).data;
step('zone created');
const sensor = (await api.createSensor({
  deviceId: `SMOKE-${stamp}`, name: 'Smoke check (simulated)', zoneId: zone.id, type: 'combined',
})).data;
step('sensor registered');

let count = 0;
const send = async (flowRate) => {
  await new Promise((resolve) => setTimeout(resolve, 5));
  count += 1;
  const reading = {
    deviceId: sensor.deviceId, flowRate, pressure: 2.5,
    recordedAt: new Date().toISOString(), clientReadingId: `sim-smoke-${stamp}-${count}`,
  };
  return { reading, result: await api.sendReading(reading) };
};

for (let i = 0; i < 4; i += 1) assert.equal((await send(20)).result.data.detection.anomalous, false);
step('4 normal readings');
let last;
for (let i = 0; i < 3; i += 1) last = await send(70);
assert.equal(last.result.meta.alertCreated, true);
step('3 abnormal readings raised a suspected leak alert');
assert.equal((await api.sendReading(last.reading)).meta.duplicate, true);
step('a retried reading is not stored twice');

const { alertId } = last.result.meta;
assert.equal((await api.acknowledge(alertId)).data.status, 'acknowledged');
step('alert acknowledged');
assert.equal((await api.resolve(alertId)).data.status, 'resolved');
step('alert resolved');
await assert.rejects(() => api.acknowledge(alertId), { code: 'ALERT_NOT_ACTIVE' });
step('acknowledging a resolved alert is rejected');

const filter = { sensorId: sensor.id, zoneId: zone.id, limit: 100 };
assert.equal((await api.readings(filter)).data.length, 7);
assert.equal((await api.events(filter)).data.length, 1);
assert.equal((await api.alerts({ limit: 100 })).data.find((a) => a.id === alertId).status, 'resolved');
step('history: 7 readings, 1 detection event, 1 resolved alert');
console.log('\nSMOKE CHECK PASSED');
