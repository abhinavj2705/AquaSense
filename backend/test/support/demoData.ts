/**
 * Sample records for the LOCAL DEMO, so every screen has something to show.
 * Readings go through the real ingestion service, so the events and alerts are
 * what detection actually decides. Everything is labelled simulated.
 */
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { createSensor } from '../../src/modules/sensors/service';
import { ingestReading } from '../../src/modules/readings/service';
import type { DemoFirestore } from './demoFirestore';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Kengeri, Banashankari, Kumbalgodu, Challaghatta: indexes into the zones. */
const POINTS: [string, number][] = [
  ['MH-104', 0], ['K-02', 0], ['K-03', 0], ['K-04', 0], ['K-05', 0], ['K-06', 0], ['K-07', 0],
  ['B-01', 1], ['B-02', 1], ['B-03', 1], ['B-04', 1], ['B-05', 1], ['B-06', 1], ['B-07', 1],
  ['K-08', 2], ['K-09', 2], ['K-10', 2], ['K-11', 2],
  ['C-01', 3], ['C-02', 3], ['C-03', 3], ['C-04', 3], ['C-05', 3],
];
const TANKS: Record<string, string> = { 'K-02': 'Kengeri holding tank', 'B-04': 'Banashankari holding tank' };
const SILENT = new Set(['K-11', 'B-07']); // stopped reporting
const NEVER = new Set(['C-05']); // registered, never reported
/** Past incidents, days ago. All resolved. */
const PAST: Record<string, number> = { 'MH-104': 6, 'K-03': 4, 'B-02': 3, 'C-04': 2, 'K-09': 1 };

const WORKERS: [string, string][] = [
  ['demo-worker', 'Field Worker'], ['demo-w-ravi', 'Ravi Kumar'], ['demo-w-meena', 'Meena Shetty'], ['demo-w-arif', 'Arif Pasha'],
];
const CITIZENS: [string, string][] = [
  ['demo-citizen', 'Citizen'], ['demo-c-lakshmi', 'Lakshmi Rao'], ['demo-c-john', 'John Dsouza'],
  ['demo-c-fatima', 'Fatima Begum'], ['demo-c-suresh', 'Suresh Gowda'], ['demo-c-anita', 'Anita Nair'],
];

type Status = 'submitted' | 'assigned' | 'accepted' | 'in_progress' | 'completed' | 'verified' | 'rejected';
const PATH: Status[] = ['submitted', 'assigned', 'accepted', 'in_progress', 'completed', 'verified'];

/** category, what happened, where, zone, status, priority, citizen, worker, hours ago */
const TICKETS: [string, string, string, number, Status, string, number, number, number][] = [
  ['leak', 'Water gushing from a broken joint near the bus stop', 'Kengeri bus terminal', 0, 'submitted', 'high', 0, -1, 1],
  ['supply', 'No water in our street since early morning', '4th Cross, Kengeri Satellite Town', 0, 'assigned', 'high', 1, 0, 5],
  ['quality', 'Tap water is brown and smells odd', 'Temple Road, Banashankari', 1, 'submitted', 'normal', 2, -1, 3],
  ['leak', 'Slow leak under the footpath, road is always wet', 'BDA Complex, Banashankari', 1, 'in_progress', 'normal', 0, 0, 30],
  ['other', 'Manhole cover is loose and tilted', 'Kumbalgodu main road', 2, 'accepted', 'normal', 3, 0, 20],
  ['leak', 'Pipe burst flooding the service lane', 'Challaghatta lake road', 3, 'completed', 'high', 4, 0, 46],
  ['supply', 'Very low pressure on the second floor', 'Sector 2, Banashankari', 1, 'verified', 'normal', 5, 1, 90],
  ['leak', 'Valve dripping continuously', 'Kengeri market gate', 0, 'verified', 'low', 0, 0, 120],
  ['quality', 'Muddy water after the repair work', 'School Road, Kumbalgodu', 2, 'assigned', 'normal', 1, 2, 9],
  ['supply', 'Water arrives for only a few minutes', 'Colony park, Challaghatta', 3, 'submitted', 'normal', 2, -1, 12],
  ['leak', 'Water pooling beside the transformer', '8th Main, Kengeri', 0, 'in_progress', 'high', 3, 1, 16],
  ['other', 'Public tap handle is broken', 'Anganwadi street, Kumbalgodu', 2, 'rejected', 'low', 4, -1, 70],
  ['leak', 'Crack in the overhead tank inlet pipe', 'Outer Ring Road junction', 1, 'assigned', 'high', 5, 3, 4],
  ['supply', 'No supply for two days', 'Lake view apartments, Challaghatta', 3, 'accepted', 'high', 0, 2, 50],
  ['leak', 'Leak near the metro pillar', 'Kengeri metro station', 0, 'completed', 'normal', 1, 3, 35],
  ['quality', 'Chlorine smell is very strong', 'Girinagar link road, Banashankari', 1, 'verified', 'low', 2, 2, 150],
  ['leak', 'Road caving in above the water line', 'Industrial area gate, Kumbalgodu', 2, 'verified', 'high', 3, 1, 200],
  ['other', 'Meter box is filled with water', '2nd Stage, Challaghatta', 3, 'submitted', 'low', 4, -1, 26],
];

function ticket(
  zones: { id: string; name: string }[],
  row: (typeof TICKETS)[number],
  citizenUid: string,
  worker: [string, string] | undefined,
) {
  const [category, description, location, zone, status, priority, , , hours] = row;
  const created = Date.now() - hours * HOUR;
  const steps: Status[] = status === 'rejected' ? ['submitted', 'rejected'] : PATH.slice(0, PATH.indexOf(status) + 1);
  const updates = steps.map((s, i) => ({
    status: s,
    at: new Date(created + (i * hours * HOUR) / (steps.length + 1)).toISOString(),
    byRole: s === 'submitted' ? 'CITIZEN' : s === 'accepted' || s === 'in_progress' || s === 'completed' ? 'WORKER' : 'ADMIN',
    note: s === 'completed' ? 'Joint replaced and pressure checked' : s === 'rejected' ? 'Privately owned tap' : null,
  }));
  return {
    citizenUid,
    category,
    description,
    location,
    zoneId: zones[zone]!.id,
    zoneName: zones[zone]!.name,
    priority,
    status,
    workerUid: worker?.[0] ?? null,
    workerName: worker?.[1] ?? null,
    updates,
    createdAt: updates[0]!.at,
    updatedAt: updates.at(-1)!.at,
  };
}

/** A newly created demo account also gets a couple of tickets to look at. */
export function seedTicketsFor(db: DemoFirestore, zones: { id: string; name: string }[], uid: string, name: string, role: string) {
  if (role !== 'CITIZEN' && role !== 'WORKER') return;
  [1, 3].forEach((index) => {
    const row = TICKETS[index]!;
    const data = role === 'WORKER'
      ? ticket(zones, row, CITIZENS[1]![0], [uid, name])
      : ticket(zones, row, uid, WORKERS[0]);
    db.seed(`complaints/c-${uid}-${index}`, data);
  });
}

export async function seedDemoData(db: DemoFirestore, zones: { id: string; name: string }[]) {
  // The same database, typed as the services see it.
  const fire = db as unknown as Firestore;
  const everyZone = zones.map((z) => z.id);
  const sensorIds = new Map<string, string>();
  for (const [deviceId, zone] of POINTS) {
    const tank = TANKS[deviceId];
    const sensor = await createSensor({
      deviceId,
      name: `${tank ?? (deviceId === 'MH-104' ? 'Manhole MH-104' : `Sensor ${deviceId}`)} (simulated)`,
      zoneId: zones[zone]!.id,
      type: 'combined',
      ...(tank && { tank: { warningPct: 70, criticalPct: 85, emergencyPct: 95, capacityLitres: deviceId === 'K-02' ? 5000 : 8000 } }),
    });
    sensorIds.set(deviceId, sensor.id);
  }

  let count = 0;
  const send = (deviceId: string, at: number, flowRate: number, pressure: number, tank?: [number, number]) =>
    ingestReading(
      {
        deviceId,
        flowRate: Math.round(flowRate * 100) / 100,
        pressure: Math.round(pressure * 100) / 100,
        ...(tank && { tankLevelPct: tank[0], downstreamFlowRate: tank[1] }),
        clientReadingId: `sim-seed-${(count += 1)}`,
      },
      { nowMs: at },
    );
  const now = Date.now();
  const wave = (i: number) => Math.sin(i * 1.7) * 0.6;
  const change = (id: string, status: string, at: number) =>
    fire.runTransaction(async (tx) => {
      const when = Timestamp.fromMillis(at);
      tx.update(fire.collection('alerts').doc(id), {
        status,
        acknowledgedAt: when,
        ...(status === 'resolved' && { resolvedAt: when }),
        updatedAt: when,
      });
    });

  for (const [n, [deviceId]] of POINTS.entries()) {
    if (NEVER.has(deviceId)) continue;
    const flow = 18 + (n % 6) * 2;
    const pressure = 2.3 + (n % 4) * 0.2;
    const tank = (level: number): [number, number] | undefined => (TANKS[deviceId] ? [level, flow] : undefined);

    const days = PAST[deviceId];
    if (days !== undefined) {
      const start = now - days * DAY;
      for (let i = 0; i < 4; i += 1) await send(deviceId, start + i * MINUTE, flow + wave(i), pressure);
      let alertId: string | null = null;
      for (let i = 4; i < 7; i += 1) alertId = (await send(deviceId, start + i * MINUTE, 68, 0.7)).alertId;
      await send(deviceId, start + 7 * MINUTE, flow, pressure);
      if (alertId) await change(alertId, 'resolved', start + 3 * HOUR);
    }

    // C-02's normal readings end earlier, to leave room for its leak.
    const latest = SILENT.has(deviceId) ? now - 5 * HOUR : now - (deviceId === 'C-02' ? 9 * MINUTE : 20_000 + n * 1000);
    for (let i = 9; i >= 0; i -= 1) {
      await send(deviceId, latest - i * 3 * MINUTE, flow + wave(i + n), pressure + wave(i) / 10, tank(34 + (i % 3)));
    }
  }

  // Current incidents: one new leak, one already acknowledged, one blocked line.
  let acknowledged: string | null = null;
  for (let i = 0; i < 3; i += 1) acknowledged = (await send('K-06', now - 12_000 + i * 1000, 64 + i, 0.8)).alertId;
  if (acknowledged) await change(acknowledged, 'acknowledged', now - 5000);
  for (const [i, level] of [42, 49, 55, 61, 68, 72, 75, 78].entries()) {
    await send('B-04', now - 9000 + i * 1000, 24, 2.6, [level, 5]);
  }
  // Last, so it is the newest: Analytics opens on it and has a loss to estimate.
  for (let i = 9; i >= 0; i -= 1) await send('C-02', now - i * 50_000, 72 + (i % 3), 0.6);

  // People.
  const person = (uid: string, name: string, role: string | null, status: string, zoneIds: string[]) =>
    db.seed(`users/${uid}`, { email: `${uid.replace('demo-', '')}@demo.invalid`, name, role, status, zoneIds });
  for (const [i, [uid, name]] of WORKERS.entries()) if (i > 0) person(uid, name, 'WORKER', 'APPROVED', everyZone);
  for (const [i, [uid, name]] of CITIZENS.entries()) if (i > 0) person(uid, name, 'CITIZEN', 'APPROVED', []);
  person('demo-o-kavya', 'Kavya Reddy', 'REGION_OFFICER', 'APPROVED', [everyZone[0]!, everyZone[2]!]);
  person('demo-a-naveen', 'Naveen Hegde', 'ADMIN', 'APPROVED', [everyZone[1]!, everyZone[3]!]);
  person('demo-p-divya', 'Divya Menon', null, 'PENDING', []);
  person('demo-p-imran', 'Imran Khan', null, 'PENDING', []);

  TICKETS.forEach((row, i) =>
    db.seed(`complaints/c-seed-${i}`, ticket(zones, row, CITIZENS[row[6]]![0], WORKERS[row[7]])),
  );

  const uids = ['demo-super-admin', 'demo-admin', 'demo-region-officer', ...WORKERS.map((w) => w[0]), ...CITIZENS.map((c) => c[0])];
  for (let i = 0; i < 24; i += 1) {
    const uid = uids[i % uids.length]!;
    db.seed(`signInEvents/seed-${i}`, {
      uid,
      email: `${uid.replace('demo-', '')}@demo.invalid`,
      createdAt: Timestamp.fromMillis(now - (i * 5 + 1) * HOUR),
    });
  }
  const actions = ['ACCESS_APPROVED', 'ALERT_ACKNOWLEDGED', 'ALERT_RESOLVED', 'ACCESS_REJECTED'];
  for (let i = 0; i < 16; i += 1) {
    db.seed(`auditLogs/seed-${i}`, {
      actorUid: i % 3 ? 'demo-admin' : 'demo-super-admin',
      actorEmail: i % 3 ? 'admin@demo.invalid' : 'super-admin@demo.invalid',
      action: actions[i % actions.length],
      targetUid: CITIZENS[i % CITIZENS.length]![0],
      detail: {},
      createdAt: Timestamp.fromMillis(now - (i * 9 + 2) * HOUR),
    });
  }

  // Keeps healthy points "reporting". It stays off a sensor the simulator is using.
  async function beat() {
    for (const [n, [deviceId]] of POINTS.entries()) {
      if (NEVER.has(deviceId) || SILENT.has(deviceId) || ['C-02', 'K-06', 'B-04'].includes(deviceId)) continue;
      const last = (
        await fire.collection('readings').where('sensorId', '==', sensorIds.get(deviceId)!).orderBy('ingestedAt', 'desc').limit(1).get()
      ).docs[0]?.data();
      const simulating =
        last && !String(last['clientReadingId']).startsWith('sim-seed-') &&
        Date.now() - (last['ingestedAt'] as Timestamp).toMillis() < 5 * MINUTE;
      if (simulating) continue;
      const flow = 18 + (n % 6) * 2;
      await send(deviceId, Date.now(), flow + wave(count), 2.3 + (n % 4) * 0.2, TANKS[deviceId] ? [35, flow] : undefined);
    }
  }
  setInterval(() => void beat().catch(() => console.error('[demo] heartbeat failed')), 2 * MINUTE).unref();
}
