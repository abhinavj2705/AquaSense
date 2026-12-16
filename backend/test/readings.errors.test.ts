import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  ingestReading,
  listReadings,
} from '../src/modules/readings/service';
import { readingDocumentId } from '../src/modules/readings/ids';
import {
  isAlreadyExistsError,
  isDatabaseUnavailableError,
  isTransactionConflictError,
  mapFirestoreError,
} from '../src/utils/firestoreErrors';
import { HttpError } from '../src/utils/httpError';
import { FakeFirestore } from './support/fakeFirestore';

const NOW = Date.parse('2026-12-16T12:00:00.000Z');

function codeError(code: number | string): Error & { code: number | string } {
  const err = new Error(`firestore ${String(code)}`) as Error & { code: number | string };
  err.code = code;
  return err;
}

function assertHttpError(
  error: unknown,
  statusCode: number,
  code: string,
): boolean {
  assert.ok(error instanceof HttpError);
  assert.equal(error.statusCode, statusCode);
  assert.equal(error.code, code);
  return true;
}

test('firestore error classification recognises common codes', () => {
  assert.equal(isAlreadyExistsError({ code: 6 }), true);
  assert.equal(isAlreadyExistsError({ code: 'ALREADY_EXISTS' }), true);
  assert.equal(isAlreadyExistsError(new Error('nope')), false);

  assert.equal(isTransactionConflictError({ code: 10 }), true);
  assert.equal(isTransactionConflictError({ code: 'ABORTED' }), true);

  assert.equal(isDatabaseUnavailableError({ code: 14 }), true);
  assert.equal(isDatabaseUnavailableError({ code: 'unavailable' }), true);
  assert.equal(isDatabaseUnavailableError({ code: 'deadline-exceeded' }), true);
});

test('firestore failures map to stable retryable API errors', () => {
  assert.throws(
    () => mapFirestoreError(codeError(10)),
    (err) => assertHttpError(err, 503, 'TRANSACTION_CONFLICT'),
  );
  assert.throws(
    () => mapFirestoreError(codeError(14)),
    (err) => assertHttpError(err, 503, 'DATABASE_UNAVAILABLE'),
  );
  assert.throws(
    () => mapFirestoreError(codeError('deadline-exceeded')),
    (err) => assertHttpError(err, 503, 'DATABASE_UNAVAILABLE'),
  );
  assert.throws(
    () => mapFirestoreError(codeError(6)),
    (err) => assertHttpError(err, 409, 'ALREADY_EXISTS'),
  );

  const unknown = new Error('unexpected failure');
  assert.throws(
    () => mapFirestoreError(unknown),
    (err) => err === unknown,
  );
});

test('ingestion surfaces transaction and availability failures instead of dropping readings', async () => {
  const conflictDb = {
    runTransaction: async () => {
      throw codeError(10);
    },
  } as unknown as Firestore;

  await assert.rejects(
    () =>
      ingestReading(
        { sensorId: 'sensor-1', flowRate: 20, pressure: 3, clientReadingId: 'err-1' },
        { db: conflictDb, nowMs: NOW },
      ),
    (err) => assertHttpError(err, 503, 'TRANSACTION_CONFLICT'),
  );

  const unavailableDb = {
    runTransaction: async () => {
      throw codeError(14);
    },
  } as unknown as Firestore;

  await assert.rejects(
    () =>
      ingestReading(
        { sensorId: 'sensor-1', flowRate: 20, pressure: 3, clientReadingId: 'err-1' },
        { db: unavailableDb, nowMs: NOW },
      ),
    (err) => assertHttpError(err, 503, 'DATABASE_UNAVAILABLE'),
  );
});

test('a failed detection read rejects the transaction without storing a reading', async () => {
  const sensorData = { deviceId: 'DEV-1', zoneId: 'zone-1', zoneName: 'Zone One' };
  const zoneData = {
    name: 'Zone One',
    expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
    expectedPressure: { min: 1, max: 4, unit: 'bar' },
    status: 'active',
  };
  const writes: string[] = [];

  const db = {
    collection(name: string) {
      const query = {
        where: () => query,
        orderBy: () => query,
        limit: () => query,
      };
      return {
        doc: (id: string) => ({ path: `${name}/${id}`, id }),
        ...query,
      };
    },
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const tx = {
        get: async (target: unknown) => {
          const path = (target as { path?: string }).path;
          if (path === 'sensors/sensor-1') {
            return { id: 'sensor-1', exists: true, data: () => sensorData };
          }
          if (path === 'pipelineZones/zone-1') {
            return { id: 'zone-1', exists: true, data: () => zoneData };
          }
          if (path?.startsWith('readings/')) {
            return { id: path.slice('readings/'.length), exists: false, data: () => undefined };
          }
          throw new Error('detection read failed');
        },
        create: (ref: { path: string }) => writes.push(`create:${ref.path}`),
        set: (ref: { path: string }) => writes.push(`set:${ref.path}`),
        update: (ref: { path: string }) => writes.push(`update:${ref.path}`),
      };
      return fn(tx);
    },
  } as unknown as Firestore;

  await assert.rejects(
    () =>
      ingestReading(
        { sensorId: 'sensor-1', flowRate: 20, pressure: 3, clientReadingId: 'err-1' },
        { db, nowMs: NOW },
      ),
    /detection read failed/,
  );
  assert.deepEqual(writes, [], 'a failed transaction must not report partial writes');
});

test('a concurrent insert race returns the already-persisted reading', async () => {
  const input = {
    sensorId: 'sensor-1',
    flowRate: 20,
    pressure: 3,
    clientReadingId: 'dedupe-1',
  };
  const expectedId = readingDocumentId(input.sensorId, input.clientReadingId);
  const stored = {
    sensorId: 'sensor-1',
    deviceId: 'DEV-1',
    zoneId: 'zone-1',
    zoneName: 'Zone One',
    flowRate: 20,
    pressure: 3,
    flowUnit: 'L/min',
    pressureUnit: 'bar',
    recordedAt: null,
    ingestedAt: Timestamp.fromMillis(NOW),
    clientReadingId: 'dedupe-1',
    detection: {
      anomalous: false,
      reasons: [],
      streak: 0,
      baseline: { flow: null, pressure: null, samples: 0, source: 'zone' },
      thresholds: { flowHigh: 50, pressureLow: 1 },
    },
  };

  // The winner commits between this request's read and its own commit.
  const fake = new FakeFirestore();
  fake.seed('sensors/sensor-1', { deviceId: 'DEV-1', zoneId: 'zone-1', zoneName: 'Zone One' });
  fake.seed('pipelineZones/zone-1', {
    name: 'Zone One',
    expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
    expectedPressure: { min: 1, max: 4, unit: 'bar' },
    status: 'active',
  });
  fake.beforeNextCommit = () => fake.seed(`readings/${expectedId}`, stored);
  const db = fake as unknown as Firestore;

  const result = await ingestReading(input, { db, nowMs: NOW });
  assert.equal(result.duplicate, true);
  assert.equal(result.reading.id, expectedId);
  assert.equal(result.reading.flowRate, 20);
  assert.equal(result.alertCreated, false);
});

test('listing failures map to a retryable database error', async () => {
  const chain = {
    where: () => chain,
    orderBy: () => chain,
    limit: () => chain,
    get: async (): Promise<unknown> => {
      throw codeError(14);
    },
  };
  const db = {
    collection: () => chain,
  } as unknown as Firestore;

  await assert.rejects(
    () =>
      listReadings(
        { limit: 10, cursor: null, sensorId: 'sensor-1', zoneId: null },
        db,
      ),
    (err) => assertHttpError(err, 503, 'DATABASE_UNAVAILABLE'),
  );
});
