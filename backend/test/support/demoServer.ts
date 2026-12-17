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
import { randomUUID } from 'node:crypto';
import { DemoFirestore, useAsFirebase } from './demoFirestore';

const PORT = Number(process.env['DEMO_PORT'] ?? 3000);

// Replace the Firebase module before any service loads it.
const db = new DemoFirestore();
useAsFirebase(db);

async function main(): Promise<void> {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const express = require('express') as typeof import('express');
  const { createApp } = require('../../src/app') as typeof import('../../src/app');
  const { createZone } =
    require('../../src/modules/zones/service') as typeof import('../../src/modules/zones/service');
  const { createSensor } =
    require('../../src/modules/sensors/service') as typeof import('../../src/modules/sensors/service');
  const { HttpError } =
    require('../../src/utils/httpError') as typeof import('../../src/utils/httpError');

  // Configuration only. No readings, events or alerts are seeded.
  const zoneIds: string[] = [];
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
    zoneIds.push(zone.id);
    await createSensor({ deviceId, name: sensorName, zoneId: zone.id, type: 'combined' });
  }
  // Matches a marker on the live map, so simulating it changes the map.
  await createSensor({ deviceId: 'MH-104', name: 'Manhole MH-104 (simulated)', zoneId: zoneIds[0]!, type: 'combined' });

  // A holding tank to show blockage and overflow monitoring. Simulated values only.
  await createSensor({
    deviceId: 'K-02',
    name: 'Holding tank K-02 (simulated)',
    zoneId: zoneIds[0]!,
    type: 'combined',
    tank: { warningPct: 70, criticalPct: 85, emergencyPct: 95, capacityLitres: 5000 },
  });

  // Demo identities instead of Google sign-in. They exist only in this server;
  // the app behind them applies the same account, role and region rules.
  const [north, harbour] = zoneIds as [string, string];
  const personas = [
    ['super-admin', 'Super Admin', 'SUPER_ADMIN', 'APPROVED', []],
    ['admin', 'Admin (North region)', 'ADMIN', 'APPROVED', [north]],
    ['region-officer', 'Region Officer (Harbour region)', 'REGION_OFFICER', 'APPROVED', [harbour]],
    ['worker', 'Field Worker', 'WORKER', 'APPROVED', [north, harbour]],
    ['citizen', 'Citizen', 'CITIZEN', 'APPROVED', []],
    ['applicant', 'New applicant (pending)', null, 'PENDING', []],
    ['rejected', 'Rejected applicant', null, 'REJECTED', []],
  ] as const;
  const identities = new Map<string, { uid: string; email: string; name: string; authTime: number }>();
  for (const [id, name, role, status, zones] of personas) {
    db.seed(`users/demo-${id}`, { email: `${id}@demo.invalid`, name, role, status, zoneIds: [...zones] });
  }

  const demo = express();
  // Tells the UI this is not Firestore.
  demo.get('/api/health/ready', (_req, res) => {
    res.json({ data: { status: 'ok', firebase: 'ok', storage: 'in-memory' } });
  });
  demo.get('/api/demo/personas', (_req, res) => {
    res.json({ data: personas.map(([id, name]) => ({ id, name })) });
  });
  demo.post('/api/demo/session', express.json(), (req, res) => {
    const body = req.body as { persona?: unknown; name?: unknown; role?: unknown };
    // "Create account" in the demo: approved at once with the chosen role, so the
    // whole experience can be shown. Without a role it waits for approval.
    if (body?.persona === 'new') {
      const applicant = String(body.name ?? '').trim().slice(0, 60);
      if (!applicant) {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a name' } });
        return;
      }
      const uid = `demo-${randomUUID()}`;
      const token = randomUUID();
      const email = `${uid.slice(5, 13)}@demo.invalid`;
      const role = ['CITIZEN', 'WORKER', 'REGION_OFFICER', 'ADMIN'].find((r) => r === body.role);
      if (role) {
        const zones = role === 'CITIZEN' ? [] : [...zoneIds];
        db.seed(`users/${uid}`, { email, name: applicant, role, status: 'APPROVED', zoneIds: zones });
      }
      identities.set(token, { uid, email, name: applicant, authTime: Date.now() / 1000 });
      res.json({ data: { token } });
      return;
    }
    const persona = personas.find(([id]) => id === body?.persona);
    if (!persona) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Unknown demo identity' } });
      return;
    }
    const [id, name] = persona;
    const token = randomUUID();
    identities.set(token, { uid: `demo-${id}`, email: `${id}@demo.invalid`, name, authTime: Date.now() / 1000 });
    res.json({ data: { token } });
  });
  const objects = new Map<string, Buffer>();
  demo.use(
    createApp({
      // In memory, like the database: nothing reaches Cloudflare.
      files: {
        put: async (key, body) => void objects.set(key, body),
        get: async (key) => objects.get(key)!,
      },
      verifyToken: async (token) => {
        const identity = identities.get(token);
        if (!identity) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue');
        return { ...identity, emailVerified: true };
      },
    }),
  );
  demo.listen(PORT, '127.0.0.1', (error?: Error) => {
    if (error) throw error;
    console.log(`[demo] IN-MEMORY demo API on http://127.0.0.1:${PORT}. Data is lost on restart.`);
  });
}

void main();
