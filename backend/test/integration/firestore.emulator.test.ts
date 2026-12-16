/**
 * Integration tests: real Admin SDK, real services, real Firestore Emulator
 * transactions. Not part of `npm test`. Run from backend/ (needs Java and the
 * Firebase CLI):
 *
 *   firebase emulators:exec --only firestore --project demo-aquaguard "npm run test:emulator"
 *
 * The emulator does not enforce composite indexes, so these do not verify them.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { ingestReading, listReadings } from '../../src/modules/readings/service';
import { acknowledgeAlert, resolveAlert } from '../../src/modules/alerts/service';
import { detectionEventId, readingDocumentId, suspectedAlertId } from '../../src/modules/readings/ids';

// Fail (never skip) without an emulator, and never touch a real project.
if (!process.env['FIRESTORE_EMULATOR_HOST']) {
  throw new Error('FIRESTORE_EMULATOR_HOST is not set; these tests require the Firestore Emulator');
}

const run = `${Date.now()}`;
const apps: App[] = [];

function newClient(): Firestore {
  const app = initializeApp({ projectId: 'demo-aquaguard' }, `emu-${run}-${apps.length}`);
  apps.push(app);
  return getFirestore(app);
}

const db = newClient();

after(async () => {
  await Promise.all(apps.map((app) => deleteApp(app)));
});

async function addSensor(key: string): Promise<string> {
  const sensorId = `${key}-${run}`;
  const zoneId = `zone-${sensorId}`;
  await db.collection('pipelineZones').doc(zoneId).set({
    name: 'Zone',
    expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
    expectedPressure: { min: 1, max: 4, unit: 'bar' },
    status: 'active',
  });
  await db
    .collection('sensors')
    .doc(sensorId)
    .set({ deviceId: `DEV-${sensorId}`, zoneId, zoneName: 'Zone' });
  return sensorId;
}

function send(sensorId: string, clientReadingId: string, flowRate = 90, client = db) {
  return ingestReading({ sensorId, flowRate, pressure: 3, clientReadingId }, { db: client });
}

async function count(collection: string, sensorId: string): Promise<number> {
  const snap = await db.collection(collection).where('sensorId', '==', sensorId).get();
  return snap.size;
}

async function state(sensorId: string) {
  return (await db.collection('detectionStates').doc(sensorId).get()).data();
}

test('a transaction persists reading, state, event, alert and sensor together', async () => {
  const id = await addSensor('ok');
  await send(id, 'a');
  await send(id, 'b');
  const third = await send(id, 'c');
  assert.equal(third.alertCreated, true);
  assert.equal(await count('readings', id), 3);
  assert.equal(await count('detectionEvents', id), 1);
  assert.equal(await count('alerts', id), 1);
  assert.equal((await state(id))?.['consecutiveAnomalies'], 3);
  assert.ok((await db.collection('sensors').doc(id).get()).data()?.['lastSeenAt']);
});

test('a commit that fails on one write applies none of them', async () => {
  const id = await addSensor('atomic');
  await send(id, 'a');
  await send(id, 'b');
  // Occupy the alert id the third reading will try to create().
  const readingId = readingDocumentId(id, 'c');
  const eventId = detectionEventId(readingId);
  await db.collection('alerts').doc(suspectedAlertId(eventId)).set({ blocker: true });

  await assert.rejects(() => send(id, 'c'), { statusCode: 409, code: 'ALREADY_EXISTS' });
  assert.equal((await db.collection('readings').doc(readingId).get()).exists, false);
  assert.equal((await db.collection('detectionEvents').doc(eventId).get()).exists, false);
  assert.equal((await state(id))?.['consecutiveAnomalies'], 2);
});

test('concurrent readings for one sensor are serialised', async () => {
  const id = await addSensor('concurrent');
  const results = await Promise.all(Array.from({ length: 6 }, (_, i) => send(id, `r${i}`)));
  assert.deepEqual(
    results.map((r) => r.detection?.streak).sort(),
    [1, 2, 3, 4, 5, 6],
  );
  assert.equal((await state(id))?.['consecutiveAnomalies'], 6);
  assert.equal(await count('detectionEvents', id), 1);
  assert.equal(await count('alerts', id), 1);
});

test('racing duplicates of the third anomaly create one of everything', async () => {
  const id = await addSensor('race');
  await send(id, 'a');
  await send(id, 'b');
  const results = await Promise.all(Array.from({ length: 5 }, () => send(id, 'c')));
  assert.equal(results.filter((r) => !r.duplicate).length, 1);
  assert.equal(new Set(results.map((r) => r.alertId)).size, 1);
  assert.equal(new Set(results.map((r) => r.detectionEventId)).size, 1);
  assert.ok(results[0]?.alertId);
  assert.equal(await count('readings', id), 3);
  assert.equal(await count('alerts', id), 1);
});

test('a retried (aborted) transaction applies its writes once', async () => {
  const id = await addSensor('retry');
  await send(id, 'a');
  await send(id, 'b');
  let attempts = 0;
  // Abort the first attempt after it has queued all of its writes.
  const flaky = new Proxy(db, {
    get(target, property) {
      if (property === 'runTransaction') {
        return <T>(work: (tx: FirebaseFirestore.Transaction) => Promise<T>) =>
          target.runTransaction(async (tx) => {
            const result = await work(tx);
            attempts += 1;
            if (attempts === 1) {
              throw Object.assign(new Error('forced abort'), { code: 10 });
            }
            return result;
          });
      }
      const value = Reflect.get(target, property) as unknown;
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const third = await send(id, 'c', 90, flaky);
  assert.equal(attempts, 2);
  assert.equal(third.alertCreated, true);
  assert.equal(await count('readings', id), 3);
  assert.equal(await count('alerts', id), 1);
  assert.equal((await state(id))?.['consecutiveAnomalies'], 3);
});

test('a new client resumes from stored state (emulator itself stays up)', async () => {
  const id = await addSensor('restart');
  await send(id, 'a');
  await send(id, 'b');
  const restarted = newClient();
  const third = await send(id, 'c', 90, restarted);
  assert.equal(third.detection?.streak, 3);
  assert.equal(third.alertCreated, true);
  const retry = await send(id, 'c', 90, restarted);
  assert.equal(retry.alertId, third.alertId);
  const page = await listReadings(
    { limit: 10, cursor: null, sensorId: id, zoneId: null },
    restarted,
  );
  assert.equal(page.data.length, 3);
});

for (const action of ['acknowledge', 'resolve'] as const) {
  test(`concurrent ${action} and ingestion leave consistent state`, async () => {
    const id = await addSensor(action);
    await send(id, 'a');
    await send(id, 'b');
    const third = await send(id, 'c');
    const alertId = third.alertId as string;
    await Promise.all([
      action === 'acknowledge'
        ? acknowledgeAlert(alertId, { db })
        : resolveAlert(alertId, { db }),
      ...['d', 'e', 'f'].map((key) => send(id, key)),
    ]);
    const alert = (await db.collection('alerts').doc(alertId).get()).data();
    assert.equal(alert?.['status'], action === 'acknowledge' ? 'acknowledged' : 'resolved');
    assert.equal(await count('alerts', id), 1);
    assert.equal((await state(id))?.['consecutiveAnomalies'], 6);
    assert.equal((await state(id))?.['activeAlertId'], action === 'acknowledge' ? alertId : null);
  });
}

test('a resumed leak finds older normal readings with the real query', async () => {
  const id = await addSensor('dip');
  for (let i = 0; i < 3; i += 1) await send(id, `n${i}`, 20);
  for (let i = 0; i < 25; i += 1) await send(id, `a${i}`, 40);
  await send(id, 'dip', 20);
  const resumed = await send(id, 'again', 40);
  assert.equal(resumed.detection?.baseline.samples, 4);
  assert.equal(resumed.detection?.anomalous, true);
  assert.equal((await state(id))?.['reference']?.flow, 20);
});

// No Authorization header, so firestore.rules applies (the Admin SDK bypasses it).
test('security rules deny unauthenticated client reads and writes', async () => {
  const url = `http://${process.env['FIRESTORE_EMULATOR_HOST']}/v1/projects/demo-aquaguard/databases/(default)/documents/sensors`;
  assert.equal((await fetch(url)).status, 403);
  const write = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fields: {} }),
  });
  assert.equal(write.status, 403);
});
