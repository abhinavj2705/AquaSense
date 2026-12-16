import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Firestore } from 'firebase-admin/firestore';
import { createSensor, sensorDocId } from '../src/modules/sensors/service';
import { HttpError } from '../src/utils/httpError';
import type { CreateSensorInput } from '../src/modules/sensors/schema';

const input: CreateSensorInput = {
  deviceId: 'DEV-123',
  name: 'Inlet',
  zoneId: 'zone-1',
  type: 'flow',
};

interface FakeDbOptions {
  withZone?: boolean;
}

function makeFakeDb(options: FakeDbOptions = {}): Firestore {
  const zones = new Map<string, { name: string }>();
  if (options.withZone !== false) {
    zones.set('zone-1', { name: 'Zone One' });
  }
  const sensors = new Map<string, Record<string, unknown>>();

  const fake = {
    collection(name: string) {
      if (name === 'pipelineZones') {
        return {
          doc: (id: string) => ({
            get: async () => ({ exists: zones.has(id), data: () => zones.get(id) }),
          }),
        };
      }
      if (name === 'sensors') {
        return {
          doc: (id: string) => ({
            create: async (data: Record<string, unknown>) => {
              if (sensors.has(id)) {
                const err = new Error('ALREADY_EXISTS') as Error & { code?: number };
                err.code = 6;
                throw err;
              }
              sensors.set(id, data);
              return {};
            },
            get: async () => ({ id, exists: sensors.has(id), data: () => sensors.get(id) }),
          }),
        };
      }
      throw new Error(`unexpected collection: ${name}`);
    },
  };

  return fake as unknown as Firestore;
}

test('sensorDocId is deterministic, device-scoped and Firestore-safe', () => {
  const a = sensorDocId('DEV-123');
  assert.equal(a, sensorDocId('DEV-123'));
  assert.notEqual(a, sensorDocId('DEV-124'));
  assert.equal(a.length, 64);
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.ok(!a.includes('/'));
});

test('duplicate device registration is rejected with 409', async () => {
  const db = makeFakeDb();
  const first = await createSensor(input, db);
  assert.equal(first.deviceId, 'DEV-123');
  assert.equal(first.id, sensorDocId('DEV-123'));

  await assert.rejects(
    () => createSensor(input, db),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.statusCode, 409);
      assert.equal(err.code, 'DEVICE_ID_CONFLICT');
      return true;
    },
  );
});

test('concurrent duplicate registration yields exactly one success', async () => {
  const db = makeFakeDb();
  const results = await Promise.allSettled([
    createSensor(input, db),
    createSensor(input, db),
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);

  const reason = (rejected[0] as PromiseRejectedResult).reason;
  assert.ok(reason instanceof HttpError);
  assert.equal(reason.statusCode, 409);
  assert.equal(reason.code, 'DEVICE_ID_CONFLICT');
});

test('unknown zone is rejected with 404 before any write', async () => {
  const db = makeFakeDb({ withZone: false });
  await assert.rejects(
    () => createSensor(input, db),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.statusCode, 404);
      assert.equal(err.code, 'ZONE_NOT_FOUND');
      return true;
    },
  );
});
