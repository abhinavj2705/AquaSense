/**
 * Stage 3.1 remediation tests: real routes and real services over the unit
 * FakeFirestore. Transaction behaviour is covered by test/integration/.
 */
import './support/highRateLimits';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Firestore } from 'firebase-admin/firestore';
import { ingestReading, listReadings } from '../src/modules/readings/service';
import { listDetectionEvents } from '../src/modules/detection-events/service';
import { acknowledgeAlert, listAlerts, resolveAlert } from '../src/modules/alerts/service';
import { detectionEventId, readingDocumentId, suspectedAlertId } from '../src/modules/readings/ids';
import { sensorDocId } from '../src/modules/sensors/service';
import { documentIdSchema } from '../src/utils/documentId';
import { mapFirestoreError } from '../src/utils/firestoreErrors';
import { HttpError } from '../src/utils/httpError';
import { FakeFirestore } from './support/fakeFirestore';
import { startServerWithEnv, type TestServer } from './server';

const fake = new FakeFirestore();
const db = fake as unknown as Firestore;
const COOLDOWN_MS = 60_000;
let nowMs = Date.parse('2026-12-16T12:00:00.000Z');
let server: TestServer;

before(async () => {
  server = await startServerWithEnv(
    { NODE_ENV: 'test', RATE_LIMIT_MAX: '100000', WRITE_RATE_LIMIT_MAX: '100000' },
    {
      readings: {
        ingest: (input) =>
          ingestReading(input, { db, nowMs: (nowMs += 1_000), cooldownMs: COOLDOWN_MS }),
        list: (params) => listReadings(params, db),
      },
      detectionEvents: { list: (params) => listDetectionEvents(params, db) },
      alerts: {
        list: (params) => listAlerts(params, db),
        acknowledge: (id) => acknowledgeAlert(id, { db, nowMs }),
        resolve: (id) => resolveAlert(id, { db, nowMs }),
      },
    },
  );
});

after(async () => {
  await server.close();
});

interface Reply {
  status: number;
  body: any;
}

async function call(path: string, method = 'GET', body?: unknown): Promise<Reply> {
  const res = await fetch(`${server.baseUrl}${path}`, {
    method,
    ...(body
      ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  });
  return { status: res.status, body: await res.json() };
}

function addSensor(id: string): void {
  fake.seed(`sensors/${id}`, { deviceId: `DEV-${id}`, zoneId: 'z1', zoneName: 'Zone' });
  fake.seed('pipelineZones/z1', {
    name: 'Zone',
    expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
    expectedPressure: { min: 1, max: 4, unit: 'bar' },
    status: 'active',
  });
}

let sequence = 0;
function send(sensorId: string, flowRate: number, clientReadingId = `r${(sequence += 1)}`) {
  return call('/api/sensors/readings', 'POST', {
    sensorId,
    flowRate,
    pressure: 3,
    clientReadingId,
  });
}

/** Three consecutive anomalies against the zone maximum of 50. */
async function episode(sensorId: string): Promise<Reply> {
  await send(sensorId, 90);
  await send(sensorId, 90);
  return send(sensorId, 90);
}

test('H2: clientReadingId is required and restricted', async () => {
  addSensor('h2v');
  const base = { sensorId: 'h2v', flowRate: 20, pressure: 3 };
  for (const clientReadingId of [undefined, '', ' padded ', 'a/b', 'a\nb', 'x'.repeat(129)]) {
    const reply = await call('/api/sensors/readings', 'POST', { ...base, clientReadingId });
    assert.equal(reply.status, 400, JSON.stringify(clientReadingId));
    assert.equal(reply.body.error.code, 'VALIDATION_ERROR');
  }
  const longest = await send('h2v', 20, `dev-1:2026-12-16T12.00_${'x'.repeat(105)}`);
  assert.equal(longest.status, 201);
});

test('H2: identical measurements with different ids are different readings', async () => {
  addSensor('h2a');
  addSensor('h2b');
  const body = { flowRate: 20, pressure: 3, recordedAt: '2026-12-16T11:59:00.000Z' };
  const post = (sensorId: string, clientReadingId: string) =>
    call('/api/sensors/readings', 'POST', { ...body, sensorId, clientReadingId });
  const one = await post('h2a', 'same-1');
  const two = await post('h2a', 'same-2');
  const otherSensor = await post('h2b', 'same-1');
  assert.deepEqual([one.status, two.status, otherSensor.status], [201, 201, 201]);
  assert.equal(new Set([one, two, otherSensor].map((r) => r.body.data.id)).size, 3);

  // Same sensor addressed by deviceId: still the same reading.
  const byDevice = await call('/api/sensors/readings', 'POST', {
    ...body,
    deviceId: 'DEV-h2a',
    clientReadingId: 'same-1',
  });
  assert.equal(byDevice.status, 200);
  assert.equal(byDevice.body.data.id, one.body.data.id);
});

test('M4: retrying the third anomaly returns the original event and alert', async () => {
  addSensor('m4');
  await send('m4', 90);
  await send('m4', 90);
  const third = await send('m4', 90, 'third');
  assert.equal(third.status, 201);
  assert.equal(third.body.meta.alertCreated, true);
  const before = fake.docs.size;

  const retry = await send('m4', 90, 'third');
  assert.equal(retry.status, 200);
  assert.equal(retry.body.meta.duplicate, true);
  assert.equal(retry.body.data.id, third.body.data.id);
  assert.equal(retry.body.meta.detectionEventId, third.body.meta.detectionEventId);
  assert.equal(retry.body.meta.alertId, third.body.meta.alertId);
  assert.ok(retry.body.meta.alertId);
  assert.equal(retry.body.meta.eventCreated, false);
  assert.equal(retry.body.meta.alertCreated, false);
  assert.equal(fake.docs.size, before, 'a retry must not write anything');

  // A record stored before `outcome` existed still reports the ids it created.
  const path = `readings/${third.body.data.id}`;
  const { outcome: _outcome, ...legacy } = fake.docs.get(path) as Record<string, unknown>;
  fake.seed(path, legacy);
  const legacyRetry = await send('m4', 90, 'third');
  assert.equal(legacyRetry.body.meta.detectionEventId, third.body.meta.detectionEventId);
  assert.equal(legacyRetry.body.meta.alertId, third.body.meta.alertId);
});

test('M3: acknowledge and resolve do not end an episode; a normal reading does', async () => {
  addSensor('m3');
  const third = await episode('m3');
  const alertId = third.body.meta.alertId as string;
  assert.equal(third.body.meta.alertSuppressedReason, null);

  await call(`/api/alerts/${alertId}/acknowledge`, 'PATCH');
  const acked = await send('m3', 90);
  assert.equal(acked.body.meta.alertSuppressedReason, 'active_alert');
  assert.equal(acked.body.meta.alertId, alertId);

  await call(`/api/alerts/${alertId}/resolve`, 'PATCH');
  nowMs += COOLDOWN_MS * 2;
  const resolved = await send('m3', 90);
  assert.equal(resolved.body.meta.alertSuppressedReason, 'episode_alert_resolved');
  assert.equal(resolved.body.meta.alertCreated, false);
  assert.equal(resolved.body.meta.alertId, alertId);
  assert.equal((await call('/api/alerts?sensorId=m3')).body.data.length, 1);

  await send('m3', 20);
  assert.equal((await send('m3', 90)).body.meta.detectionEventId, null);
  await send('m3', 90);
  const second = await send('m3', 90);
  assert.equal(second.body.meta.eventCreated, true);
  assert.equal(second.body.meta.alertCreated, true);
  assert.notEqual(second.body.meta.alertId, alertId);
});

test('M3: cooldown still suppresses, then allows the alert within the episode', async () => {
  addSensor('m3c');
  const first = await episode('m3c');
  await call(`/api/alerts/${first.body.meta.alertId}/resolve`, 'PATCH');
  await send('m3c', 20);
  const suppressed = await episode('m3c');
  assert.equal(suppressed.body.meta.alertSuppressedReason, 'cooldown');
  assert.equal(suppressed.body.meta.alertId, null);
  nowMs += COOLDOWN_MS * 2;
  const later = await send('m3c', 90);
  assert.equal(later.body.meta.alertCreated, true);
  assert.equal(later.body.meta.detectionEventId, suppressed.body.meta.detectionEventId);
});

test('M2: linked/suppressed statuses and alertRelation are consistent', async () => {
  addSensor('m2');
  const first = await episode('m2');
  await send('m2', 20);
  const covered = await episode('m2');
  assert.equal(covered.body.meta.alertId, first.body.meta.alertId);
  await call(`/api/alerts/${first.body.meta.alertId}/resolve`, 'PATCH');
  await send('m2', 20);
  const cooled = await episode('m2');

  const linked = (await call('/api/detection-events?sensorId=m2&status=linked')).body.data;
  const relations = Object.fromEntries(linked.map((e: any) => [e.id, e.alertRelation]));
  assert.deepEqual(relations, {
    [first.body.meta.detectionEventId]: 'created',
    [covered.body.meta.detectionEventId]: 'existing',
  });
  const suppressed = (await call('/api/detection-events?sensorId=m2&status=suppressed')).body.data;
  assert.deepEqual(
    suppressed.map((e: any) => [e.id, e.alertRelation, e.alertId]),
    [[cooled.body.meta.detectionEventId, 'none', null]],
  );
  assert.equal((await call('/api/detection-events?sensorId=m2&status=open')).body.data.length, 0);
});

test('pagination survives a status change on the cursor document', async () => {
  addSensor('pg');
  for (let i = 0; i < 3; i += 1) {
    const reply = await episode('pg');
    await call(`/api/alerts/${reply.body.meta.alertId}/resolve`, 'PATCH');
    await send('pg', 20);
    nowMs += COOLDOWN_MS * 2;
  }
  // Re-open them so a status=active walk has three items.
  for (const id of fake.ids('alerts')) {
    const path = `alerts/${id}`;
    if (fake.docs.get(path)?.['sensorId'] === 'pg') {
      fake.seed(path, { ...fake.docs.get(path), status: 'active' });
    }
  }
  const page1 = await call('/api/alerts?sensorId=pg&status=active&limit=1');
  await call(`/api/alerts/${page1.body.meta.nextCursor}/acknowledge`, 'PATCH');
  const page2 = await call(
    `/api/alerts?sensorId=pg&status=active&limit=5&cursor=${page1.body.meta.nextCursor}`,
  );
  assert.equal(page2.status, 200);
  assert.equal(page2.body.data.length, 2);
});

test('M1: application-generated ids are accepted', () => {
  const eventId = detectionEventId(readingDocumentId('s', 'c'));
  for (const id of [
    sensorDocId('DEV-1'),
    readingDocumentId('s', 'c'),
    eventId,
    suspectedAlertId(eventId),
    'Ab3dEf6hIj9kLm2nOp5q',
    'sensor-1',
  ]) {
    assert.equal(documentIdSchema.safeParse(id).success, true, id);
  }
});

test('M1: unsafe ids return 400 everywhere they are accepted', async () => {
  const unsafe = ['a/b', '.', '..', 'a\u0000b', 'a\nb', '__reserved__', 'x'.repeat(129)];
  for (const bad of unsafe) {
    const q = encodeURIComponent(bad);
    const requests = [
      call('/api/sensors/readings', 'POST', {
        sensorId: bad,
        flowRate: 1,
        pressure: 1,
        clientReadingId: 'm1',
      }),
      call('/api/sensors', 'POST', { deviceId: 'd', name: 'n', zoneId: bad, type: 'flow' }),
      call(`/api/readings?cursor=${q}`),
      call(`/api/readings?sensorId=${q}`),
      call(`/api/detection-events?cursor=${q}`),
      call(`/api/alerts?cursor=${q}`),
      call(`/api/alerts?zoneId=${q}`),
      call(`/api/sensors?cursor=${q}`),
      call(`/api/zones?cursor=${q}`),
    ];
    // "." and ".." are normalised away by URL parsing before routing.
    if (bad !== '.' && bad !== '..') {
      requests.push(call(`/api/alerts/${q}/acknowledge`, 'PATCH'));
      requests.push(call(`/api/alerts/${q}/resolve`, 'PATCH'));
    }
    for (const reply of await Promise.all(requests)) {
      assert.equal(reply.status, 400, `${JSON.stringify(bad)} ${JSON.stringify(reply.body)}`);
      assert.equal(reply.body.error.code, 'VALIDATION_ERROR');
    }
  }
});

function codeOf(err: unknown): { status: number; code: string; message: string } {
  try {
    mapFirestoreError(err);
  } catch (mapped) {
    assert.ok(mapped instanceof HttpError);
    return { status: mapped.statusCode, code: mapped.code, message: mapped.message };
  }
}

test('H4: missing-index and not-found errors map to structured server errors', () => {
  const raw = '9 FAILED_PRECONDITION: The query requires an index. You can create it here: https://x';
  const mapped = codeOf(Object.assign(new Error(raw), { code: 9 }));
  assert.equal(mapped.status, 500);
  assert.equal(mapped.code, 'INDEX_CONFIGURATION_REQUIRED');
  assert.ok(!mapped.message.includes('https'));

  const other = Object.assign(new Error('9 FAILED_PRECONDITION: something else'), { code: 9 });
  assert.throws(() => mapFirestoreError(other), (err) => err === other);

  assert.equal(codeOf({ code: 5 }).code, 'DATABASE_RESOURCE_NOT_FOUND');
  assert.equal(codeOf({ code: 5 }).status, 503);
});

test('H4: a missing index on a list request reaches the client as a 500', async () => {
  const chain: any = {
    where: () => chain,
    orderBy: () => chain,
    limit: () => chain,
    get: async () => {
      throw Object.assign(new Error('The query requires an index.'), { code: 9 });
    },
  };
  await assert.rejects(
    () =>
      listReadings(
        { limit: 1, cursor: null, sensorId: 's', zoneId: null },
        { collection: () => chain } as unknown as Firestore,
      ),
    { statusCode: 500, code: 'INDEX_CONFIGURATION_REQUIRED' },
  );
});

test('H4: firebase.json points at the composite index file', () => {
  const config = JSON.parse(readFileSync('firebase.json', 'utf8'));
  assert.equal(config.firestore.indexes, 'firestore.indexes.json');
  const { indexes } = JSON.parse(readFileSync(config.firestore.indexes, 'utf8'));
  assert.equal(indexes.length, 18);
  assert.ok(
    indexes.some(
      (index: any) =>
        index.collectionGroup === 'readings' &&
        index.fields.map((field: any) => field.fieldPath).join(',') ===
          'sensorId,zoneId,detection.baselineEligible,ingestedAt',
    ),
  );
});

test('known limitation: a zero flow baseline flags any flow as HIGH_FLOW', async () => {
  addSensor('zero');
  for (let i = 0; i < 3; i += 1) await send('zero', 0);
  const reply = await send('zero', 0.1);
  assert.deepEqual(reply.body.data.detection.reasons, ['HIGH_FLOW']);
});

// ---- Stage 3.1.1: episode-scoped baseline ----

function episodeOf(sensorId: string): any {
  return fake.docs.get(`detectionStates/${sensorId}`)?.['episode'];
}

/** History of 20 L/min, so flowHigh is 25; 40 is anomalous but under the zone max of 50. */
async function withHistory(sensorId: string): Promise<void> {
  addSensor(sensorId);
  for (let i = 0; i < 3; i += 1) await send(sensorId, 20);
}

test('episode baseline holds for 25 anomalies and raises one alert', async () => {
  await withHistory('long');
  const first = await send('long', 40);
  const snapshot = episodeOf('long');
  assert.equal(snapshot.baseline.source, 'recent_normal');
  assert.equal(snapshot.baseline.flow, 20);
  assert.equal(snapshot.thresholds.flowHigh, 25);

  const replies = [first];
  for (let i = 2; i <= 25; i += 1) replies.push(await send('long', 40));

  for (const [index, reply] of replies.entries()) {
    const { detection } = reply.body.data;
    assert.equal(detection.anomalous, true, `anomaly ${index + 1}`);
    assert.equal(detection.streak, index + 1);
    assert.deepEqual(detection.baseline, snapshot.baseline);
    assert.deepEqual(detection.thresholds, snapshot.thresholds);
    assert.equal(reply.body.meta.alertCreated, index === 2);
  }
  assert.deepEqual(episodeOf('long'), snapshot);
  assert.equal((await call('/api/alerts?sensorId=long')).body.data.length, 1);
  assert.equal((await call('/api/detection-events?sensorId=long')).body.data.length, 1);
});

test('a normal reading clears the snapshot and the next episode takes a fresh one', async () => {
  await withHistory('fresh');
  for (let i = 0; i < 25; i += 1) await send('fresh', 40);

  // Judged against the snapshot, which it satisfies.
  const normal = await send('fresh', 22);
  assert.equal(normal.body.data.detection.anomalous, false);
  assert.equal(normal.body.data.detection.thresholds.flowHigh, 25);
  assert.equal(normal.body.data.detection.streak, 0);
  assert.equal(episodeOf('fresh'), null);

  await send('fresh', 22);
  await send('fresh', 22);
  await send('fresh', 40);
  assert.equal(episodeOf('fresh').baseline.flow, 22);
  assert.equal(episodeOf('fresh').thresholds.flowHigh, 27.5);
});

test('an episode with no history keeps the zone thresholds', async () => {
  addSensor('nohistory');
  for (let i = 0; i < 4; i += 1) await send('nohistory', 90);
  assert.deepEqual(episodeOf('nohistory'), {
    baseline: { flow: null, pressure: null, samples: 0, source: 'zone' },
    thresholds: { flowHigh: 50, pressureLow: 1 },
  });
});

test('duplicates neither start nor reset an episode', async () => {
  await withHistory('dup');
  await send('dup', 20, 'old-normal');
  await send('dup', 40, 'first');
  const snapshot = fake.docs.get('detectionStates/dup');
  assert.equal((await send('dup', 40, 'first')).body.meta.duplicate, true);
  assert.equal((await send('dup', 20, 'old-normal')).body.meta.duplicate, true);
  assert.deepEqual(fake.docs.get('detectionStates/dup'), snapshot);

  await send('dup', 20, 'ends-episode');
  await send('dup', 40, 'first');
  assert.equal(episodeOf('dup'), null, 'a replayed anomaly must not reopen an episode');
});

test('state written before the episode field existed gets a snapshot once', async () => {
  await withHistory('legacy');
  await send('legacy', 40);
  const { episode: _episode, ...legacy } = fake.docs.get('detectionStates/legacy') as any;
  fake.seed('detectionStates/legacy', legacy);

  const second = await send('legacy', 40);
  assert.equal(second.body.data.detection.streak, 2);
  assert.equal(second.body.data.detection.thresholds.flowHigh, 25);
  assert.equal(episodeOf('legacy').thresholds.flowHigh, 25);
});

test('a snapshot from another zone is not reused', async () => {
  await withHistory('moved');
  await send('moved', 40);
  const state = fake.docs.get('detectionStates/moved') as any;
  fake.seed('detectionStates/moved', {
    ...state,
    zoneId: 'old-zone',
    episode: { ...state.episode, thresholds: { flowHigh: 1, pressureLow: 1 } },
  });
  assert.equal((await send('moved', 40)).body.data.detection.thresholds.flowHigh, 25);
});

// ---- Stage 3.1.2: history recovery and staleness (simulated Firestore) ----

const DAY_MS = 24 * 60 * 60 * 1000;
const OLDER_QUERY = 'readings:sensorId==,zoneId==,detection.baselineEligible==,ingestedAt>=';
const olderQueries = () => fake.queries.filter((query) => query === OLDER_QUERY).length;

for (const dips of [1, 2]) {
  test(`a resumed leak is caught after ${dips} normal reading(s)`, async () => {
    const id = `dip${dips}`;
    await withHistory(id);
    for (let i = 0; i < 25; i += 1) await send(id, 40);
    for (let i = 0; i < dips; i += 1) {
      assert.equal((await send(id, 20)).body.data.detection.streak, 0);
    }
    assert.equal(episodeOf(id), null);

    const before = olderQueries();
    const resumed = await send(id, 40);
    const { detection } = resumed.body.data;
    assert.equal(detection.anomalous, true);
    assert.equal(detection.streak, 1);
    assert.equal(detection.baseline.source, 'recent_normal');
    assert.equal(detection.baseline.flow, 20);
    assert.equal(detection.baseline.samples, 3 + dips);
    assert.equal(detection.thresholds.flowHigh, 25);
    assert.equal(olderQueries(), before + 1);

    // The new snapshot is reused without searching again; alert policy holds.
    await send(id, 40);
    const third = await send(id, 40);
    assert.equal(olderQueries(), before + 1);
    assert.equal(third.body.meta.eventCreated, true);
    assert.equal(third.body.meta.alertSuppressedReason, 'active_alert');
    assert.equal((await call(`/api/alerts?sensorId=${id}`)).body.data.length, 1);
  });
}

test('the older search takes at most 10 samples and never an anomalous one', async () => {
  addSensor('many');
  for (let i = 0; i < 6; i += 1) await send('many', 20);
  // 22 is still normal against a baseline of 20.
  for (let i = 0; i < 6; i += 1) await send('many', 22);
  for (let i = 0; i < 25; i += 1) await send('many', 40);
  await send('many', 22);
  const { baseline } = (await send('many', 40)).body.data.detection;
  assert.equal(baseline.samples, 10);
  assert.equal(baseline.flow, 22); // newest 10 normals: 22 x7 and 20 x3
});

test('the older search is skipped when the newest 20 are enough', async () => {
  await withHistory('cheap');
  const before = olderQueries();
  for (let i = 0; i < 4; i += 1) await send('cheap', 20);
  await send('cheap', 40);
  assert.equal(olderQueries(), before);
});

test('a baseline older than the maximum age is not reused', async () => {
  await withHistory('stale-recent');
  nowMs += 7 * DAY_MS + 60_000;
  const { detection } = (await send('stale-recent', 40)).body.data;
  assert.deepEqual(detection.baseline, { flow: null, pressure: null, samples: 0, source: 'zone' });
  assert.equal(detection.thresholds.flowHigh, 50);
});

test('the older search does not return stale samples', async () => {
  await withHistory('stale-old');
  nowMs += 6 * DAY_MS;
  for (let i = 0; i < 25; i += 1) await send('stale-old', 40);
  nowMs += 2 * DAY_MS; // the normals are now 8 days old, the anomalies 2
  await send('stale-old', 20);
  const { detection } = (await send('stale-old', 40)).body.data;
  // Documented fallback: one eligible sample is not enough.
  assert.equal(detection.baseline.source, 'zone');
  assert.equal(detection.baseline.samples, 1);
  assert.equal(detection.anomalous, false);
});

test('a duplicate after a dip neither searches nor changes state', async () => {
  await withHistory('dup-dip');
  for (let i = 0; i < 25; i += 1) await send('dup-dip', 40);
  await send('dup-dip', 20);
  await send('dup-dip', 40, 'resumed');
  const state = fake.docs.get('detectionStates/dup-dip');
  const before = olderQueries();
  assert.equal((await send('dup-dip', 40, 'resumed')).body.meta.duplicate, true);
  assert.equal(olderQueries(), before);
  assert.deepEqual(fake.docs.get('detectionStates/dup-dip'), state);
});
