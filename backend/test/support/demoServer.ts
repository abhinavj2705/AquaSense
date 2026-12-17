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
  const { seedDemoData, seedTicketsFor } = require('./demoData') as typeof import('./demoData');
  const { HttpError } =
    require('../../src/utils/httpError') as typeof import('../../src/utils/httpError');

  const zones: { id: string; name: string }[] = [];
  for (const name of ['Kengeri', 'Banashankari', 'Kumbalgodu', 'Challaghatta']) {
    const zone = await createZone({
      name,
      expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
      expectedPressure: { min: 1, max: 4, unit: 'bar' },
      status: 'active',
    });
    zones.push({ id: zone.id, name });
  }
  const zoneIds = zones.map((z) => z.id);

  // Demo identities instead of Google sign-in. They exist only in this server;
  // the app behind them applies the same account, role and region rules.
  const [kengeri, banashankari, kumbalgodu, challaghatta] = zoneIds as [string, string, string, string];
  const personas = [
    ['super-admin', 'Super Admin', 'SUPER_ADMIN', 'APPROVED', []],
    ['admin', 'Admin (Kengeri region)', 'ADMIN', 'APPROVED', [kengeri, kumbalgodu]],
    ['region-officer', 'Region Officer (Banashankari region)', 'REGION_OFFICER', 'APPROVED', [banashankari, challaghatta]],
    ['worker', 'Field Worker', 'WORKER', 'APPROVED', zoneIds],
    ['citizen', 'Citizen', 'CITIZEN', 'APPROVED', []],
    ['applicant', 'New applicant (pending)', null, 'PENDING', []],
    ['rejected', 'Rejected applicant', null, 'REJECTED', []],
  ] as const;
  const identities = new Map<string, { uid: string; email: string; name: string; authTime: number }>();
  for (const [id, name, role, status, zones] of personas) {
    db.seed(`users/demo-${id}`, { email: `${id}@demo.invalid`, name, role, status, zoneIds: [...zones] });
  }

  await seedDemoData(db, zones);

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
        const held = role === 'CITIZEN' ? [] : [...zoneIds];
        db.seed(`users/${uid}`, { email, name: applicant, role, status: 'APPROVED', zoneIds: held });
        seedTicketsFor(db, zones, uid, applicant, role);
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
