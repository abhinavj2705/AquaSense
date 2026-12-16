/**
 * LOCAL DEMO ONLY (npm run demo): the real routes, validation and detection over
 * the in-memory FakeFirestore. No Firebase credentials, nothing is persisted,
 * and it listens on loopback only. Never deploy this.
 */
if (process.env['NODE_ENV'] === 'production') {
  console.error('[demo] refusing to run with NODE_ENV=production.');
  process.exit(1);
}
Object.assign(process.env, {
  NODE_ENV: 'development',
  RATE_LIMIT_MAX: '100000',
  WRITE_RATE_LIMIT_MAX: '100000',
  // Lets the demo be repeated without waiting out the alert cooldown.
  ALERT_COOLDOWN_MS: '0',
});
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { FakeFirestore } from './fakeFirestore';

const PORT = 3000;
const sentinel = FieldValue.serverTimestamp();

const stamp = (data: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(data).map(([key, value]) => [
      key,
      value instanceof FieldValue && value.isEqual(sentinel) ? Timestamp.now() : value,
    ]),
  );

/** Adds add() and ref.create(), which zone and sensor creation use. */
class DemoFirestore extends FakeFirestore {
  override collection(name: string) {
    const query = super.collection(name);
    const ref = (id: string) => ({
      ...query.doc(id),
      create: async (data: Record<string, unknown>) => {
        if (this.docs.has(`${name}/${id}`)) {
          throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });
        }
        this.docs.set(`${name}/${id}`, stamp(data));
      },
    });
    return {
      ...query,
      doc: ref,
      add: async (data: Record<string, unknown>) => {
        const id = `demo${this.docs.size + 1}`;
        this.docs.set(`${name}/${id}`, stamp(data));
        return ref(id);
      },
    };
  }
}

// Replace the Firebase module before any service loads it.
const db = new DemoFirestore();
const firebase = require.resolve('../../src/lib/firebase');
require.cache[firebase] = {
  id: firebase,
  filename: firebase,
  loaded: true,
  exports: {
    getDb: () => db,
    initFirebase: () => {},
    isFirebaseReady: () => true,
    checkFirestoreHealth: async () => ({ ok: true, reason: 'ok' }),
  },
} as unknown as NodeJS.Module;

async function main(): Promise<void> {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const express = require('express') as typeof import('express');
  const { createApp } = require('../../src/app') as typeof import('../../src/app');
  const { createZone } =
    require('../../src/modules/zones/service') as typeof import('../../src/modules/zones/service');
  const { createSensor } =
    require('../../src/modules/sensors/service') as typeof import('../../src/modules/sensors/service');

  // Configuration only. No readings, events or alerts are seeded.
  for (const [zoneName, deviceId, sensorName] of [
    ['North Reservoir Main', 'SIM-NORTH-01', 'North inlet (simulated)'],
    ['Harbour District', 'SIM-HARBOUR-01', 'Harbour branch (simulated)'],
  ] as const) {
    const zone = await createZone({
      name: zoneName,
      expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
      expectedPressure: { min: 1, max: 4, unit: 'bar' },
      status: 'active',
    });
    await createSensor({ deviceId, name: sensorName, zoneId: zone.id, type: 'combined' });
  }

  const demo = express();
  // Tells the UI this is not Firestore.
  demo.get('/api/health/ready', (_req, res) => {
    res.json({ data: { status: 'ok', firebase: 'ok', storage: 'in-memory' } });
  });
  demo.use(createApp());
  demo.listen(PORT, '127.0.0.1', (error?: Error) => {
    if (error) throw error;
    console.log(`[demo] IN-MEMORY demo API on http://127.0.0.1:${PORT}. Data is lost on restart.`);
  });
}

void main();
