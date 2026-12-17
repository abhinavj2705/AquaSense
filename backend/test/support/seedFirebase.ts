/**
 * Seeds the configured Cloud Firestore database with realistic sample data
 * (zones, sensors, readings, detection states/events, alerts, complaints,
 * sample users, sign-ins and audit entries) without overwriting real users
 * or existing zones.
 *
 * Run from repo root: npm run seed:firebase
 */
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { DemoFirestore, useAsFirebase } from './demoFirestore';

loadEnv({ path: resolve(__dirname, '../../.env') });

const sentinel = FieldValue.serverTimestamp();

function sanitize(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value instanceof FieldValue && value.isEqual(sentinel)) {
      out[key] = Timestamp.now();
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

async function commitBatches(
  db: Firestore,
  entries: [string, Record<string, unknown>][],
): Promise<void> {
  const CHUNK = 400;
  for (let i = 0; i < entries.length; i += CHUNK) {
    const batch = db.batch();
    for (const [path, data] of entries.slice(i, i + CHUNK)) {
      batch.set(db.doc(path), sanitize(data));
    }
    await batch.commit();
  }
}

async function main(): Promise<void> {
  const { initFirebase, getDb } = require('../../src/lib/firebase') as typeof import('../../src/lib/firebase');
  initFirebase();
  const realDb = getDb();

  // Read existing zones and real users before switching the module cache to DemoFirestore.
  const existingZonesSnap = await realDb.collection('pipelineZones').get();
  const existingZonesByName = new Map<string, { id: string; data: Record<string, unknown> }>();
  for (const doc of existingZonesSnap.docs) {
    const data = doc.data();
    existingZonesByName.set(String(data['name'] ?? '').toLowerCase(), { id: doc.id, data });
  }

  const existingUsersSnap = await realDb.collection('users').get();
  const realUserIds = new Set(
    existingUsersSnap.docs.filter((d) => !d.id.startsWith('demo-')).map((d) => d.id),
  );

  // Build all records cleanly in memory first (runs real detection without needing composite indexes yet).
  const demoDb = new DemoFirestore();
  useAsFirebase(demoDb);

  const { seedDemoData } = require('./demoData') as typeof import('./demoData');
  const { createSensor } = require('../../src/modules/sensors/service') as typeof import('../../src/modules/sensors/service');
  const { ingestReading } = require('../../src/modules/readings/service') as typeof import('../../src/modules/readings/service');

  const zoneNames = ['Kengeri', 'Banashankari', 'Kumbalgodu', 'Challaghatta'] as const;
  const zones: { id: string; name: string }[] = [];
  const skipWritePaths = new Set<string>();

  for (const name of zoneNames) {
    const existing = existingZonesByName.get(name.toLowerCase());
    if (existing) {
      demoDb.seed(`pipelineZones/${existing.id}`, existing.data);
      zones.push({ id: existing.id, name });
      skipWritePaths.add(`pipelineZones/${existing.id}`);
    } else {
      const id = `zone-${name.toLowerCase()}`;
      const now = Timestamp.now();
      demoDb.seed(`pipelineZones/${id}`, {
        name,
        description: `${name} municipal distribution sector`,
        expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
        expectedPressure: { min: 1, max: 4, unit: 'bar' },
        status: 'active',
        sensorCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      zones.push({ id, name });
    }
  }

  const [kengeri, banashankari, kumbalgodu, challaghatta] = zones.map((z) => z.id) as [
    string,
    string,
    string,
    string,
  ];
  const personas = [
    ['admin', 'Admin (Kengeri region)', 'ADMIN', 'APPROVED', [kengeri, kumbalgodu]],
    ['region-officer', 'Region Officer (Banashankari region)', 'REGION_OFFICER', 'APPROVED', [banashankari, challaghatta]],
    ['worker', 'Field Worker', 'WORKER', 'APPROVED', [kengeri, banashankari, kumbalgodu, challaghatta]],
    ['citizen', 'Citizen', 'CITIZEN', 'APPROVED', []],
    ['applicant', 'New applicant (pending)', null, 'PENDING', []],
    ['rejected', 'Rejected applicant', null, 'REJECTED', []],
  ] as const;

  for (const [id, name, role, status, zIds] of personas) {
    demoDb.seed(`users/demo-${id}`, {
      email: `${id}@demo.invalid`,
      name,
      role,
      status,
      zoneIds: [...zIds],
      createdAt: Timestamp.now(),
    });
  }

  await seedDemoData(demoDb, zones);

  // If the user already added a custom zone (e.g. "bhumi"), attach sample sensors + readings so it is populated too.
  for (const doc of existingZonesSnap.docs) {
    const zName = String(doc.data()['name'] ?? '');
    if (zoneNames.some((n) => n.toLowerCase() === zName.toLowerCase())) continue;
    demoDb.seed(`pipelineZones/${doc.id}`, doc.data());
    skipWritePaths.add(`pipelineZones/${doc.id}`);

    const flow = (doc.data()['expectedFlowRate'] as { min?: number; max?: number } | undefined) ?? { min: 10, max: 50 };
    const pres = (doc.data()['expectedPressure'] as { min?: number; max?: number } | undefined) ?? { min: 1, max: 4 };
    const baseFlow = ((flow.min ?? 10) + (flow.max ?? 50)) / 2;
    const basePres = ((pres.min ?? 1) + (pres.max ?? 4)) / 2;
    const prefix = zName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || 'ZN';
    const existingSensors = await realDb.collection('sensors').where('zoneId', '==', doc.id).get();
    if (existingSensors.empty) {
      for (const idx of [1, 2]) {
        const deviceId = `${prefix}-0${idx}`;
        await createSensor({
          deviceId,
          name: `${zName} sensor 0${idx} (simulated)`,
          zoneId: doc.id,
          type: 'combined',
        });
        const now = Date.now();
        for (let r = 5; r >= 0; r -= 1) {
          await ingestReading(
            {
              deviceId,
              flowRate: Math.round((baseFlow + (r % 2 === 0 ? 0.8 : -0.6)) * 100) / 100,
              pressure: Math.round((basePres + (r % 2 === 0 ? 0.05 : -0.05)) * 100) / 100,
              clientReadingId: `sim-seed-${prefix}-${idx}-${r}`,
            },
            { nowMs: now - r * 3 * 60_000 },
          );
        }
      }
    }
  }

  // Filter out real users and already-existing zones so we never overwrite them.
  const entries = [...demoDb.docs.entries()].filter(([path]) => {
    if (skipWritePaths.has(path)) return false;
    if (path.startsWith('users/') && realUserIds.has(path.slice('users/'.length))) return false;
    return true;
  });

  console.log(`Seeding ${entries.length} documents into Firestore...`);
  await commitBatches(realDb, entries);

  for (const col of [
    'pipelineZones',
    'sensors',
    'readings',
    'detectionStates',
    'detectionEvents',
    'alerts',
    'complaints',
    'users',
    'signInEvents',
    'auditLogs',
  ]) {
    const snap = await realDb.collection(col).count().get();
    console.log(`  ${col}: ${snap.data().count}`);
  }
  console.log('Firestore seed complete.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
