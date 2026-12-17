import { useState } from 'react';
import { Overview } from './Overview.tsx';
import { Incidents, sensorHealth } from './Incidents.tsx';
import { Tanks } from '../tanks/Tanks.tsx';
import { tankStatuses } from '../tanks/tanks.ts';
import { RaiseTicket } from '../complaints/RaiseTicket.tsx';
import { useUser } from '../auth/AuthGate.tsx';
import { api } from '../../shared/api/index.ts';
import type { Reading } from '../../shared/api/types.ts';
import { LineChart } from '../../shared/components/charts.tsx';
import { LastSeen } from '../../shared/components/LastSeen.tsx';
import { SimulatedTag } from '../simulator/SimulatedTag.tsx';
import { Async, Badge, Breakdown, Card, EmptyState, PageHeader, StatCard, Table } from '../../shared/components/ui.tsx';
import { formatAge, formatNumber, formatTime, pageCount, REGISTRATION } from '../../shared/lib/format.ts';
import { isSimulated } from '../simulator/simulator.ts';
import { useApi } from '../../shared/lib/useApi.ts';
import { KIND_LABELS } from '../alerts/kinds.ts';

/** Flow and pressure for one sensor among the latest readings. */
function Monitoring({ readings }: { readings: Reading[] }) {
  const [chosen, setChosen] = useState('');
  const devices = new Map(readings.map((r) => [r.sensorId, `${r.deviceId} · ${r.zoneName}`]));
  const sensorId = devices.has(chosen) ? chosen : readings[0]?.sensorId;
  const series = readings.filter((r) => r.sensorId === sensorId).reverse();
  const limits = series.at(-1)?.detection?.thresholds;
  const points = (key: 'flowRate' | 'pressure') =>
    series.map((r) => ({ label: formatTime(r.ingestedAt), value: r[key] }));

  return (
    <>
      <label className="muted">
        Monitoring{' '}
        <select value={sensorId} onChange={(e) => setChosen(e.target.value)}>
          {[...devices].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <div className="grid-two">
        <Card title="Flow rate (L/min)">
          <LineChart title="Flow rate" unit="L/min" points={points('flowRate')}
            limit={limits && { value: limits.flowHigh, label: 'High limit' }} />
        </Card>
        <Card title="Pressure (bar)">
          <LineChart title="Pressure" unit="bar" points={points('pressure')}
            limit={limits && { value: limits.pressureLow, label: 'Minimum' }} />
        </Card>
      </div>
    </>
  );
}

const GUIDE = [
  ['map', 'Look at the map', 'Coloured points need attention. Try the 3D view.'],
  ['alerts', 'Handle alerts', 'Acknowledge, then resolve once checked.'],
  ['complaints', 'Handle tickets', 'Send a worker and verify the result.'],
  ['analytics', 'Study trends', 'Flow, pressure and estimated loss.'],
] as const;

/** Plain next steps, so a new user knows what the pages are for. */
function Guide({ role }: { role: string }) {
  return (
    <nav className="guide" aria-label="What to do here">
      {GUIDE.map(([page, title, text], i) => (
        <a key={page} href={`#/${page}`}>
          <b>{i + 1}</b>
          <span><strong>{title}</strong><small>{text}</small></span>
        </a>
      ))}
      {role === 'SUPER_ADMIN' && (
        <a href="#/preview">
          <b>★</b>
          <span><strong>View other roles</strong><small>See each dashboard layout.</small></span>
        </a>
      )}
    </nav>
  );
}

const TITLES = {
  SUPER_ADMIN: ['System dashboard', 'Every region of the water network'],
  ADMIN: ['Administration dashboard', 'Your region: accounts, sensors and alerts'],
  REGION_OFFICER: ['Region dashboard', 'Incidents and sensors in your region'],
} as const;

export function Dashboard() {
  const { role, name, email } = useUser();
  const [zoneId, setZone] = useState('');
  const [title, subtitle] = TITLES[role as keyof typeof TITLES];
  // Loaded separately so one failing endpoint does not blank the others.
  // shortcut: counts come from the latest 100 records; add count endpoints past that.
  const zones = useApi(() => api.zones({ limit: 100 }));
  const sensors = useApi(() => api.sensors({ zoneId, limit: 100 }), zoneId);
  const alerts = useApi(() => api.alerts({ zoneId, limit: 100 }), zoneId);
  const readings = useApi(() => api.readings({ zoneId, limit: 30 }), zoneId);
  const events = useApi(() => api.events({ zoneId, limit: 5 }), zoneId);
  // Tank trends need more history than the latest-readings table.
  const history = useApi(() => api.readings({ zoneId, limit: 100 }), zoneId);
  const server = useApi(api.health);
  const database = useApi(api.ready);

  /** A count that stays on screen after a failed refresh must say it is old. */
  const stale = (r: { data: unknown; error: unknown }) =>
    r.error ? (r.data ? 'Could not refresh: older value' : 'Unavailable') : undefined;
  const simulated = readings.data?.data.some((r) => isSimulated(r.clientReadingId));
  const inAlerts = alerts.data?.data ?? [];
  const inSensors = sensors.data?.data ?? [];
  const open = alerts.data && inAlerts.filter((a) => a.status !== 'resolved').length;
  const resolved = alerts.data && inAlerts.filter((a) => a.status === 'resolved').length;
  const all = [zones, sensors, alerts, readings, events, history, server, database];
  const tanks = tankStatuses(inSensors, history.data?.data ?? [], inAlerts);
  const health = database.error
    ? { value: server.error ? 'Offline' : 'Degraded', hint: server.error ? 'Backend not reachable' : 'Backend up, database unavailable' }
    : database.data
      ? database.data.data.storage === 'in-memory'
        ? role === 'SUPER_ADMIN'
          ? { value: 'Online', hint: 'Temporary in-memory storage' }
          : { value: 'Demo', hint: 'In-memory database, not Firestore' }
        : { value: 'Healthy', hint: server.data ? `Backend up ${Math.floor(server.data.data.uptime / 60)} min` : 'Database connected' }
      : { value: '—', hint: 'Checking…' };

  return (
    <>
      <PageHeader title={title} subtitle={`Welcome, ${name || email}. ${subtitle}.`}>
        <select aria-label="Filter by zone" value={zoneId} onChange={(e) => setZone(e.target.value)}>
          <option value="">All zones</option>
          {zones.data?.data.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
        </select>
        <button onClick={() => all.forEach((r) => r.refresh())}>Refresh</button>
      </PageHeader>
      {alerts.data && <Incidents alerts={inAlerts} />}
      <Guide role={role} />
      <Overview role={role} zoneId={zoneId} />
      {/* The system overview stays clean; each reading still shows its source below. */}
      {simulated && role !== 'SUPER_ADMIN' && (
        <p className="notice"><SimulatedTag /> The latest readings include simulated sensor data, not real measurements.</p>
      )}
      <div className="grid-cards">
        <StatCard href="#/zones" icon="zones" label="Pipeline zones" value={zones.data ? (zoneId ? 1 : pageCount(zones.data)) : '—'} hint={stale(zones) ?? (zoneId ? 'Selected zone' : undefined)} />
        <StatCard href="#/sensors" icon="sensors" label="Registered sensors" value={sensors.data ? pageCount(sensors.data) : '—'} hint={stale(sensors)} />
        <StatCard href="#/alerts" icon="alerts" warn={!!open} label="Open incidents" value={open ?? '—'}
          hint={stale(alerts) ?? (alerts.data ? `Latest alerts checked: ${alerts.data.data.length}` : undefined)} />
        <StatCard href="#/alerts" icon="check" label="Resolved alerts" value={resolved ?? '—'} hint="Among the latest alerts" />
        <StatCard href="#/map" icon="drop" warn={tanks.some((t) => t.severity !== 'normal')} label="Tanks at risk"
          value={sensors.data && alerts.data ? tanks.filter((t) => t.severity !== 'normal').length : '—'}
          hint={tanks.length ? `of ${tanks.length} monitored` : 'No tank configured'} />
        <StatCard icon="analytics" label="System health" value={health.value} hint={zoneId ? `Whole system · ${health.hint}` : health.hint} />
      </div>

      <Async result={readings}>
        {({ data }) =>
          data.length === 0 ? (
            <Card title="Flow and pressure">
              <EmptyState title="No readings yet" hint="Charts appear once a sensor reports." />
            </Card>
          ) : (
            <>
              <Monitoring readings={data} />
              <Card title="Latest readings">
                <Table
                  rows={data.slice(0, 6)}
                  columns={[
                    { header: 'State', cell: (r) => (r.detection ? <Badge status={r.detection.anomalous ? 'anomalous' : 'normal'} /> : '—') },
                    { header: 'Device', cell: (r) => r.deviceId },
                    { header: 'Source', cell: (r) => (isSimulated(r.clientReadingId) ? <SimulatedTag /> : 'Device') },
                    { header: 'Zone', cell: (r) => r.zoneName },
                    { header: 'Flow (L/min)', cell: (r) => formatNumber(r.flowRate) },
                    { header: 'Pressure (bar)', cell: (r) => formatNumber(r.pressure) },
                    { header: 'Received', cell: (r) => formatTime(r.ingestedAt) },
                  ]}
                />
              </Card>
            </>
          )
        }
      </Async>

      <Tanks sensors={inSensors} readings={history.data?.data ?? []} alerts={inAlerts} />

      <div className="grid-two">
        <Card title="Sensor health">
          <Breakdown ready={!!sensors.data} rows={sensorHealth(inSensors)} />
        </Card>
        <Card title="Alert status">
          <Breakdown ready={!!alerts.data} rows={(['active', 'acknowledged', 'resolved'] as const).map((s) => ({ label: s, value: inAlerts.filter((a) => a.status === s).length, warn: s === 'active' }))} />
        </Card>
        <Card title="Sensor registration">
          <Breakdown ready={!!sensors.data} rows={(['online', 'offline', 'maintenance'] as const).map((s) => ({ label: REGISTRATION[s], value: inSensors.filter((x) => x.status === s).length }))} />
          <p className="muted">A setting on each record, not a connection check. Live device status is not monitored.</p>
        </Card>
      </div>

      <div className="grid-two">
        <Card title="Open alerts">
          <Async result={alerts}>
            {({ data }) => {
              const rows = data.filter((a) => a.status !== 'resolved').slice(0, 5);
              return rows.length === 0 ? (
                <EmptyState title="No open alerts" hint="None among the latest alerts." />
              ) : (
                <Table
                  rows={rows}
                  columns={[
                    { header: 'Status', cell: (a) => <Badge status={a.status} /> },
                    { header: 'Type', cell: (a) => KIND_LABELS[a.kind] },
                    { header: 'Device', cell: (a) => a.deviceId },
                    { header: 'Raised', cell: (a) => formatAge(a.createdAt) },
                    { header: '', cell: (a) => <a href={`#/alerts/${a.id}`}>Review</a> },
                  ]}
                />
              );
            }}
          </Async>
        </Card>
        <Card title="Recent detection events">
          <Async result={events}>
            {({ data }) =>
              data.length === 0 ? (
                <EmptyState title="No detection events" hint="Three abnormal readings in a row record one." />
              ) : (
                <Table
                  rows={data}
                  columns={[
                    { header: 'Status', cell: (e) => <Badge status={e.status} /> },
                    { header: 'Device', cell: (e) => e.deviceId },
                    { header: 'Reason', cell: (e) => e.reasons.map((r) => r.replace('_', ' ').toLowerCase()).join(', ') },
                    { header: 'When', cell: (e) => formatAge(e.createdAt) },
                  ]}
                />
              )
            }
          </Async>
        </Card>
      </div>

      <Card title="Sensor last seen">
        <Async result={sensors}>
          {({ data }) =>
            data.length === 0 ? (
              <EmptyState title="No sensors yet" hint="Register one on the Sensors page." />
            ) : (
              <Table
                rows={[...data].sort((a, b) => (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? '')).slice(0, 8)}
                columns={[
                  { header: 'Sensor', cell: (s) => s.name },
                  { header: 'Zone', cell: (s) => s.zoneName },
                  { header: 'Last seen', cell: (s) => <LastSeen at={s.lastSeenAt} /> },
                ]}
              />
            )
          }
        </Async>
      </Card>
      <RaiseTicket />
    </>
  );
}
