import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PipelineZone, Sensor } from '../src/types/domain';
import { MemoryPipeline, makeSensor, makeZone, newMemoryStore } from './support/memoryPipeline';
import { startServerWithEnv, type TestServer } from './server';

const START = Date.parse('2026-12-16T12:00:00.000Z');
const COOLDOWN_MS = 60_000;

/** Each ingest advances the clock by one second so ordering is deterministic. */
function makeClock(startMs: number = START) {
  let nowMs = startMs;
  return {
    next: (): number => {
      const current = nowMs;
      nowMs += 1_000;
      return current;
    },
    advance: (ms: number): void => {
      nowMs += ms;
    },
  };
}

interface ApiResponse {
  status: number;
  body: {
    data?: unknown;
    meta?: Record<string, unknown>;
    error?: { code: string; message: string; details?: unknown };
  };
}

async function api(
  server: TestServer,
  path: string,
  init?: RequestInit,
): Promise<ApiResponse> {
  const headers: Record<string, string> = {};
  if (init?.body) {
    headers['content-type'] = 'application/json';
  }
  const res = await fetch(`${server.baseUrl}${path}`, { ...init, headers });
  return { status: res.status, body: (await res.json()) as ApiResponse['body'] };
}

function postReading(
  server: TestServer,
  body: Record<string, unknown>,
): Promise<ApiResponse> {
  return api(server, '/api/sensors/readings', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

async function ingestOk(
  server: TestServer,
  body: Record<string, unknown>,
): Promise<ApiResponse> {
  const response = await postReading(server, body);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response;
}

interface Fixture {
  sensor: Sensor;
  zone: PipelineZone;
}

function addFixture(pipeline: MemoryPipeline, key: string): Fixture {
  const zone = pipeline.addZone(makeZone({ id: `zone-${key}`, name: `Zone ${key}` }));
  const sensor = pipeline.addSensor(
    makeSensor({
      id: `sensor-${key}`,
      deviceId: `DEV-${key}`,
      name: `Sensor ${key}`,
      zoneId: zone.id,
      zoneName: zone.name,
    }),
  );
  return { sensor, zone };
}

async function sendNormals(
  server: TestServer,
  fixture: Fixture,
  count: number,
): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await ingestOk(server, {
      sensorId: fixture.sensor.id,
      flowRate: 20,
      pressure: 3,
      clientReadingId: `${fixture.sensor.id}-normal-${i}`,
    });
  }
}

async function sendAnomalies(
  server: TestServer,
  fixture: Fixture,
  count: number,
  startIndex = 0,
): Promise<ApiResponse[]> {
  const responses: ApiResponse[] = [];
  for (let i = 0; i < count; i += 1) {
    responses.push(
      await ingestOk(server, {
        sensorId: fixture.sensor.id,
        flowRate: 40,
        pressure: 3,
        clientReadingId: `${fixture.sensor.id}-anomaly-${startIndex + i}`,
      }),
    );
  }
  return responses;
}

const apiClock = makeClock();
const apiPipeline = new MemoryPipeline({ cooldownMs: COOLDOWN_MS, clock: apiClock.next });
let server: TestServer;

before(async () => {
  server = await startServerWithEnv(
    {
      NODE_ENV: 'test',
      RATE_LIMIT_MAX: '100000',
      WRITE_RATE_LIMIT_MAX: '100000',
    },
    {
      readings: apiPipeline.readingsService,
      detectionEvents: apiPipeline.detectionEventsService,
      alerts: apiPipeline.alertsService,
    },
  );
});

after(async () => {
  await server.close();
});

test('ingestion validates identity, measurements and timestamps', async () => {
  const invalid = await postReading(server, { flowRate: 20, pressure: 3 });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error?.code, 'VALIDATION_ERROR');

  const both = await postReading(server, {
    sensorId: 'sensor-x',
    clientReadingId: 'valid-0',
    deviceId: 'DEV-x',
    flowRate: 20,
    pressure: 3,
  });
  assert.equal(both.status, 400);
  assert.equal(both.body.error?.code, 'VALIDATION_ERROR');

  const negative = await postReading(server, {
    sensorId: 'sensor-x',
    clientReadingId: 'valid-1',
    flowRate: -1,
    pressure: 3,
  });
  assert.equal(negative.status, 400);

  const spoofed = await postReading(server, {
    sensorId: 'sensor-x',
    clientReadingId: 'valid-2',
    flowRate: 20,
    pressure: 3,
    ingestedAt: '2026-01-01T00:00:00.000Z',
  });
  assert.equal(spoofed.status, 400, 'server ingestion time must not be accepted from clients');

  const notFinite = await postReading(server, {
    sensorId: 'sensor-x',
    clientReadingId: 'valid-3',
    flowRate: '20',
    pressure: 3,
  });
  assert.equal(notFinite.status, 400);

  const unknownSensor = await postReading(server, {
    sensorId: 'missing-sensor',
    clientReadingId: 'valid-4',
    flowRate: 20,
    pressure: 3,
  });
  assert.equal(unknownSensor.status, 404);
  assert.equal(unknownSensor.body.error?.code, 'SENSOR_NOT_FOUND');

  addFixture(apiPipeline, 'orphan');
  apiPipeline.addSensor(
    makeSensor({ id: 'sensor-no-zone', deviceId: 'DEV-no-zone', zoneId: 'missing-zone' }),
  );
  const unknownZone = await postReading(server, {
    sensorId: 'sensor-no-zone',
    clientReadingId: 'valid-5',
    flowRate: 20,
    pressure: 3,
  });
  assert.equal(unknownZone.status, 404);
  assert.equal(unknownZone.body.error?.code, 'ZONE_NOT_FOUND');

  const fixture = addFixture(apiPipeline, 'time');
  const future = await postReading(server, {
    sensorId: fixture.sensor.id,
    flowRate: 20,
    pressure: 3,
    recordedAt: new Date(apiClock.next() + 10 * 60 * 1000).toISOString(),
    clientReadingId: 'future-1',
  });
  assert.equal(future.status, 400);
  assert.equal(future.body.error?.code, 'INVALID_TIMESTAMP');
});

test('accepted readings use server time, preserve device time and deduplicate', async () => {
  const fixture = addFixture(apiPipeline, 'ingest');
  const recordedAt = '2026-12-16T11:59:00.000Z';

  const first = await ingestOk(server, {
    sensorId: fixture.sensor.id,
    flowRate: 20,
    pressure: 3,
    recordedAt,
    clientReadingId: 'ingest-1',
  });
  const reading = first.body.data as Record<string, unknown>;
  assert.equal(reading['sensorId'], fixture.sensor.id);
  assert.equal(reading['deviceId'], fixture.sensor.deviceId);
  assert.equal(reading['zoneId'], fixture.zone.id);
  assert.equal(reading['flowRate'], 20);
  assert.equal(reading['pressure'], 3);
  assert.equal(reading['recordedAt'], recordedAt);
  assert.equal(typeof reading['ingestedAt'], 'string');
  assert.notEqual(reading['ingestedAt'], recordedAt);
  assert.equal(first.body.meta?.['duplicate'], false);
  assert.equal(first.body.meta?.['alertCreated'], false);
  assert.equal(reading['detection'] instanceof Object, true);

  const duplicate = await postReading(server, {
    sensorId: fixture.sensor.id,
    flowRate: 20,
    pressure: 3,
    recordedAt,
    clientReadingId: 'ingest-1',
  });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.meta?.['duplicate'], true);
  assert.equal((duplicate.body.data as Record<string, unknown>)['id'], reading['id']);

  const count = [...apiPipeline.store.readings.values()].filter(
    (item) => item.sensorId === fixture.sensor.id,
  ).length;
  assert.equal(count, 1, 'a duplicate submission must not store a second reading');

  const concurrent = addFixture(apiPipeline, 'concurrent');
  const body = {
    sensorId: concurrent.sensor.id,
    flowRate: 20,
    pressure: 3,
    clientReadingId: 'concurrent-1',
  };
  const [left, right] = await Promise.all([postReading(server, body), postReading(server, body)]);
  const statuses = [left.status, right.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 201]);
  const duplicates = [left, right].map((item) => item.body.meta?.['duplicate']).sort();
  assert.deepEqual(duplicates, [false, true]);
  const concurrentCount = [...apiPipeline.store.readings.values()].filter(
    (item) => item.sensorId === concurrent.sensor.id,
  ).length;
  assert.equal(concurrentCount, 1);
});

test('deviceId resolves the sensor and unknown devices are rejected', async () => {
  const fixture = addFixture(apiPipeline, 'device');
  const created = await ingestOk(server, {
    deviceId: fixture.sensor.deviceId,
    flowRate: 20,
    pressure: 3,
    clientReadingId: 'device-1',
  });
  assert.equal((created.body.data as Record<string, unknown>)['sensorId'], fixture.sensor.id);

  const unknown = await postReading(server, {
    deviceId: 'DEV-missing',
    clientReadingId: 'device-2',
    flowRate: 20,
    pressure: 3,
  });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error?.code, 'SENSOR_NOT_FOUND');
});

test('three consecutive anomalies open one suspected-leak alert', async () => {
  const fixture = addFixture(apiPipeline, 'detect');
  await sendNormals(server, fixture, 3);

  const first = await sendAnomalies(server, fixture, 1);
  assert.equal(first[0]?.body.meta?.['eventCreated'], false);
  assert.equal(first[0]?.body.meta?.['alertCreated'], false);
  assert.equal(
    (first[0]?.body.data as { detection: { streak: number } }).detection.streak,
    1,
  );

  const second = await sendAnomalies(server, fixture, 1, 1);
  assert.equal(second[0]?.body.meta?.['alertCreated'], false);
  assert.equal(
    (second[0]?.body.data as { detection: { streak: number } }).detection.streak,
    2,
  );

  const third = await sendAnomalies(server, fixture, 1, 2);
  const thirdData = third[0]?.body.data as {
    detection: { streak: number; reasons: string[]; thresholds: { flowHigh: number } };
  };
  assert.equal(third[0]?.body.meta?.['eventCreated'], true);
  assert.equal(third[0]?.body.meta?.['alertCreated'], true);
  assert.equal(thirdData.detection.streak, 3);
  assert.deepEqual(thirdData.detection.reasons, ['HIGH_FLOW']);
  assert.equal(thirdData.detection.thresholds.flowHigh, 25);

  const readings = await api(server, `/api/readings?sensorId=${fixture.sensor.id}&limit=100`);
  assert.equal(readings.status, 200);
  const readingRows = readings.body.data as Array<{
    ingestedAt: string;
    detection: { streak: number };
  }>;
  assert.equal(readingRows.length, 6);
  assert.deepEqual(
    readingRows.map((row) => row.detection.streak),
    [3, 2, 1, 0, 0, 0],
  );
  for (let i = 1; i < readingRows.length; i += 1) {
    assert.ok(
      Date.parse(readingRows[i - 1]?.ingestedAt as string) >
        Date.parse(readingRows[i]?.ingestedAt as string),
      'readings are newest-first',
    );
  }

  const events = await api(
    server,
    `/api/detection-events?sensorId=${fixture.sensor.id}&status=linked`,
  );
  assert.equal(events.status, 200);
  const eventRows = events.body.data as Array<Record<string, unknown>>;
  assert.equal(eventRows.length, 1);
  assert.equal(eventRows[0]?.['status'], 'linked');
  assert.deepEqual(eventRows[0]?.['reasons'], ['HIGH_FLOW']);
  assert.deepEqual(eventRows[0]?.['observed'], { flowRate: 40, pressure: 3 });
  assert.equal((eventRows[0]?.['thresholds'] as { flowHigh: number }).flowHigh, 25);
  assert.equal(
    (eventRows[0]?.['baseline'] as { source: string }).source,
    'recent_normal',
  );
  assert.equal(typeof eventRows[0]?.['alertId'], 'string');

  const alerts = await api(server, `/api/alerts?sensorId=${fixture.sensor.id}`);
  assert.equal(alerts.status, 200);
  const alertRows = alerts.body.data as Array<Record<string, unknown>>;
  assert.equal(alertRows.length, 1);
  assert.equal(alertRows[0]?.['kind'], 'suspected_leak');
  assert.equal(alertRows[0]?.['confirmed'], false);
  assert.equal(alertRows[0]?.['status'], 'active');
  assert.deepEqual(alertRows[0]?.['reasons'], ['HIGH_FLOW']);
  assert.equal(alertRows[0]?.['detectionEventId'], eventRows[0]?.['id']);
});

test('a normal reading resets the streak before three new anomalies', async () => {
  const fixture = addFixture(apiPipeline, 'reset');
  await sendNormals(server, fixture, 3);

  const twoAnomalies = await sendAnomalies(server, fixture, 2);
  assert.equal(twoAnomalies[0]?.body.meta?.['alertCreated'], false);
  assert.equal(twoAnomalies[1]?.body.meta?.['alertCreated'], false);

  await ingestOk(server, {
    sensorId: fixture.sensor.id,
    flowRate: 20,
    pressure: 3,
    clientReadingId: 'reset-normal',
  });

  const afterReset = await sendAnomalies(server, fixture, 2, 10);
  assert.equal(afterReset[0]?.body.meta?.['eventCreated'], false);
  assert.equal(afterReset[1]?.body.meta?.['alertCreated'], false);

  const third = await sendAnomalies(server, fixture, 1, 12);
  assert.equal(third[0]?.body.meta?.['eventCreated'], true);
  assert.equal(third[0]?.body.meta?.['alertCreated'], true);

  const events = await api(server, `/api/detection-events?sensorId=${fixture.sensor.id}`);
  assert.equal((events.body.data as unknown[]).length, 1);
  const alerts = await api(server, `/api/alerts?sensorId=${fixture.sensor.id}`);
  assert.equal((alerts.body.data as unknown[]).length, 1);
});

test('cooldown suppresses rapid re-alerts and expires', async () => {
  const fixture = addFixture(apiPipeline, 'cooldown');
  await sendNormals(server, fixture, 3);
  await sendAnomalies(server, fixture, 3);

  const firstAlerts = await api(server, `/api/alerts?sensorId=${fixture.sensor.id}`);
  const firstAlert = (firstAlerts.body.data as Array<{ id: string }>)[0];
  assert.ok(firstAlert);

  const resolved = await api(server, `/api/alerts/${firstAlert.id}/resolve`, {
    method: 'PATCH',
  });
  assert.equal(resolved.status, 200);

  await ingestOk(server, {
    sensorId: fixture.sensor.id,
    flowRate: 20,
    pressure: 3,
    clientReadingId: 'cooldown-normal-1',
  });
  const duringCooldown = await sendAnomalies(server, fixture, 3, 100);
  const final = duringCooldown[2];
  assert.equal(final?.body.meta?.['eventCreated'], true);
  assert.equal(final?.body.meta?.['alertCreated'], false);
  assert.equal(final?.body.meta?.['alertSuppressedReason'], 'cooldown');

  const suppressedEvents = await api(
    server,
    `/api/detection-events?sensorId=${fixture.sensor.id}&status=suppressed`,
  );
  assert.equal((suppressedEvents.body.data as unknown[]).length, 1);

  apiClock.advance(COOLDOWN_MS + 1_000);
  await ingestOk(server, {
    sensorId: fixture.sensor.id,
    flowRate: 20,
    pressure: 3,
    clientReadingId: 'cooldown-normal-2',
  });
  const afterCooldown = await sendAnomalies(server, fixture, 3, 200);
  assert.equal(afterCooldown[2]?.body.meta?.['eventCreated'], true);
  assert.equal(afterCooldown[2]?.body.meta?.['alertCreated'], true);
  assert.equal(afterCooldown[2]?.body.meta?.['alertSuppressedReason'], null);

  const alerts = await api(server, `/api/alerts?sensorId=${fixture.sensor.id}`);
  const alertRows = alerts.body.data as Array<{ status: string }>;
  assert.equal(alertRows.length, 2);
  assert.deepEqual(
    alertRows.map((alert) => alert.status),
    ['active', 'resolved'],
  );
});

test('an active or acknowledged alert suppresses new alerts for the sensor', async () => {
  const fixture = addFixture(apiPipeline, 'active');
  await sendNormals(server, fixture, 3);
  await sendAnomalies(server, fixture, 3);

  const alerts = await api(server, `/api/alerts?sensorId=${fixture.sensor.id}`);
  const alert = (alerts.body.data as Array<{ id: string }>)[0];
  assert.ok(alert);

  await ingestOk(server, {
    sensorId: fixture.sensor.id,
    flowRate: 20,
    pressure: 3,
    clientReadingId: 'active-normal-1',
  });
  const suppressed = await sendAnomalies(server, fixture, 3, 300);
  assert.equal(suppressed[2]?.body.meta?.['eventCreated'], true);
  assert.equal(suppressed[2]?.body.meta?.['alertCreated'], false);
  assert.equal(suppressed[2]?.body.meta?.['alertSuppressedReason'], 'active_alert');

  const acknowledged = await api(server, `/api/alerts/${alert.id}/acknowledge`, {
    method: 'PATCH',
  });
  assert.equal(acknowledged.status, 200);
  assert.equal((acknowledged.body.data as { status: string }).status, 'acknowledged');

  await ingestOk(server, {
    sensorId: fixture.sensor.id,
    flowRate: 20,
    pressure: 3,
    clientReadingId: 'active-normal-2',
  });
  const afterAck = await sendAnomalies(server, fixture, 3, 400);
  assert.equal(afterAck[2]?.body.meta?.['alertSuppressedReason'], 'active_alert');

  const finalAlerts = await api(server, `/api/alerts?sensorId=${fixture.sensor.id}`);
  assert.equal((finalAlerts.body.data as unknown[]).length, 1);
});

test('alert acknowledgement and resolution transitions are durable and idempotent', async () => {
  const fixture = addFixture(apiPipeline, 'ack');
  await sendNormals(server, fixture, 3);
  await sendAnomalies(server, fixture, 3);

  const listed = await api(server, `/api/alerts?sensorId=${fixture.sensor.id}`);
  const alert = (listed.body.data as Array<{ id: string }>)[0];
  assert.ok(alert);

  const ack = await api(server, `/api/alerts/${alert.id}/acknowledge`, { method: 'PATCH' });
  assert.equal(ack.status, 200);
  const acknowledged = ack.body.data as { status: string; acknowledgedAt: string | null };
  assert.equal(acknowledged.status, 'acknowledged');
  assert.equal(typeof acknowledged.acknowledgedAt, 'string');

  const secondAck = await api(server, `/api/alerts/${alert.id}/acknowledge`, {
    method: 'PATCH',
  });
  assert.equal(secondAck.status, 200);
  assert.equal(
    (secondAck.body.data as { acknowledgedAt: string }).acknowledgedAt,
    acknowledged.acknowledgedAt,
  );

  const resolve = await api(server, `/api/alerts/${alert.id}/resolve`, { method: 'PATCH' });
  assert.equal(resolve.status, 200);
  const resolved = resolve.body.data as { status: string; resolvedAt: string | null };
  assert.equal(resolved.status, 'resolved');
  assert.equal(typeof resolved.resolvedAt, 'string');

  const resolveAgain = await api(server, `/api/alerts/${alert.id}/resolve`, {
    method: 'PATCH',
  });
  assert.equal(resolveAgain.status, 200);
  assert.equal(
    (resolveAgain.body.data as { resolvedAt: string }).resolvedAt,
    resolved.resolvedAt,
  );

  const staleAck = await api(server, `/api/alerts/${alert.id}/acknowledge`, {
    method: 'PATCH',
  });
  assert.equal(staleAck.status, 409);
  assert.equal(staleAck.body.error?.code, 'ALERT_NOT_ACTIVE');

  const missingAck = await api(server, '/api/alerts/alt_missing/acknowledge', {
    method: 'PATCH',
  });
  assert.equal(missingAck.status, 404);
  assert.equal(missingAck.body.error?.code, 'ALERT_NOT_FOUND');

  const missingResolve = await api(server, '/api/alerts/alt_missing/resolve', {
    method: 'PATCH',
  });
  assert.equal(missingResolve.status, 404);
  assert.equal(missingResolve.body.error?.code, 'ALERT_NOT_FOUND');
});

test('list endpoints paginate deterministically and reject invalid queries', async () => {
  const fixture = addFixture(apiPipeline, 'page');
  await sendNormals(server, fixture, 5);

  const seen: string[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 3; page += 1) {
    const query: string = `/api/readings?sensorId=${fixture.sensor.id}&limit=2${
      cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
    }`;
    const response: ApiResponse = await api(server, query);
    assert.equal(response.status, 200);
    const rows = response.body.data as Array<{ id: string }>;
    seen.push(...rows.map((row) => row.id));
    cursor = (response.body.meta?.['nextCursor'] as string | null) ?? null;
  }
  assert.equal(new Set(seen).size, 5, 'pagination must not repeat or drop readings');
  assert.equal(cursor, null);

  const tooSmall = await api(server, '/api/readings?limit=0');
  assert.equal(tooSmall.status, 400);
  const tooLarge = await api(server, '/api/readings?limit=101');
  assert.equal(tooLarge.status, 400);
  const badCursor = await api(server, '/api/readings?cursor=does-not-exist');
  assert.equal(badCursor.status, 400);
  assert.equal(badCursor.body.error?.code, 'INVALID_CURSOR');

  const other = addFixture(apiPipeline, 'page-other');
  const firstPage = await api(server, `/api/readings?sensorId=${fixture.sensor.id}&limit=2`);
  const cursorId = firstPage.body.meta?.['nextCursor'] as string;
  const mismatched = await api(
    server,
    `/api/readings?sensorId=${other.sensor.id}&cursor=${encodeURIComponent(cursorId)}`,
  );
  assert.equal(mismatched.status, 400);
  assert.equal(mismatched.body.error?.code, 'INVALID_CURSOR');

  const badStatus = await api(server, '/api/detection-events?status=bogus');
  assert.equal(badStatus.status, 400);
  const badAlertStatus = await api(server, '/api/alerts?status=bogus');
  assert.equal(badAlertStatus.status, 400);

  const invalidEventCursor = await api(server, '/api/detection-events?cursor=nope');
  assert.equal(invalidEventCursor.status, 400);
  const invalidAlertCursor = await api(server, '/api/alerts?cursor=nope');
  assert.equal(invalidAlertCursor.status, 400);
});

test('a restarted process resumes streak and alert state from the durable store', async () => {
  const store = newMemoryStore();
  const clock = makeClock();
  const first = new MemoryPipeline({ store, clock: clock.next, cooldownMs: COOLDOWN_MS });
  const zone = first.addZone(makeZone({ id: 'zone-restart', name: 'Restart Zone' }));
  const sensor = first.addSensor(
    makeSensor({
      id: 'sensor-restart',
      deviceId: 'DEV-RESTART',
      zoneId: zone.id,
      zoneName: zone.name,
    }),
  );
  const body = (index: number, flowRate: number) => ({
    sensorId: sensor.id,
    flowRate,
    pressure: 3,
    clientReadingId: `restart-${index}`,
  });

  await first.ingest(body(0, 20));
  await first.ingest(body(1, 20));
  await first.ingest(body(2, 20));
  await first.ingest(body(3, 40));
  await first.ingest(body(4, 40));

  // Simulate a new server process reading the same durable documents.
  const second = new MemoryPipeline({ store, clock: clock.next, cooldownMs: COOLDOWN_MS });
  const third = await second.ingest(body(5, 40));
  assert.equal(third.eventCreated, true);
  assert.equal(third.alertCreated, true);
  assert.equal(third.detection?.streak, 3);

  const fourth = await second.ingest(body(6, 40));
  assert.equal(fourth.eventCreated, false);
  assert.equal(fourth.alertCreated, false);

  const events = [...store.events.values()].filter((event) => event.sensorId === sensor.id);
  const alerts = [...store.alerts.values()].filter((alert) => alert.sensorId === sensor.id);
  assert.equal(events.length, 1);
  assert.equal(alerts.length, 1);
});
