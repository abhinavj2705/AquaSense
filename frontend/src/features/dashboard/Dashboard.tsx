import { useState } from 'react';
import { Overview } from './Overview.tsx';
import { useUser } from '../auth/AuthGate.tsx';
import { api } from '../../shared/api/index.ts';
import type { Reading } from '../../shared/api/types.ts';
import { LineChart } from '../../shared/components/charts.tsx';
import { LastSeen } from '../../shared/components/LastSeen.tsx';
import { SimulatedTag } from '../simulator/SimulatedTag.tsx';
import { Async, Badge, Card, EmptyState, PageHeader, StatCard, Table } from '../../shared/components/ui.tsx';
import { formatAge, formatNumber, formatTime, pageCount } from '../../shared/lib/format.ts';
import { isSimulated } from '../simulator/simulator.ts';
import { useApi } from '../../shared/lib/useApi.ts';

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

const TITLES = {
  SUPER_ADMIN: ['System dashboard', 'Every region of the water network'],
  ADMIN: ['Administration dashboard', 'Your region: accounts, sensors and alerts'],
  REGION_OFFICER: ['Region dashboard', 'Incidents and sensors in your region'],
} as const;

export function Dashboard() {
  const { role } = useUser();
  const [title, subtitle] = TITLES[role as keyof typeof TITLES];
  // Loaded separately so one failing endpoint does not blank the others.
  // shortcut: unfiltered latest pages need no composite index; use server-side
  // filters and counts once there is more than one page of alerts.
  const zones = useApi(() => api.zones({ limit: 100 }));
  const sensors = useApi(() => api.sensors({ limit: 100 }));
  const alerts = useApi(() => api.alerts({ limit: 20 }));
  const readings = useApi(() => api.readings({ limit: 30 }));
  const events = useApi(() => api.events({ limit: 5 }));
  const server = useApi(api.health);
  const database = useApi(api.ready);

  /** A count that stays on screen after a failed refresh must say it is old. */
  const stale = (r: { data: unknown; error: unknown }) =>
    r.error ? (r.data ? 'Could not refresh: older value' : 'Unavailable') : undefined;
  const simulated = readings.data?.data.some((r) => isSimulated(r.clientReadingId));
  const open = alerts.data?.data.filter((a) => a.status !== 'resolved').length;
  const all = [zones, sensors, alerts, readings, events, server, database];
  const health = database.error
    ? { value: server.error ? 'Offline' : 'Degraded', hint: server.error ? 'Backend not reachable' : 'Backend up, database unavailable' }
    : database.data
      ? database.data.data.storage === 'in-memory'
        ? { value: 'Demo', hint: 'In-memory database, not Firestore' }
        : { value: 'Healthy', hint: server.data ? `Backend up ${Math.floor(server.data.data.uptime / 60)} min` : 'Database connected' }
      : { value: '—', hint: 'Checking…' };

  return (
    <>
      <PageHeader title={title} subtitle={subtitle}>
        <button onClick={() => all.forEach((r) => r.refresh())}>Refresh</button>
      </PageHeader>
      <Overview role={role} />
      {simulated && (
        <p className="notice"><SimulatedTag /> The latest readings include simulated sensor data, not real measurements.</p>
      )}
      <div className="grid-cards">
        <StatCard label="Pipeline zones" value={zones.data ? pageCount(zones.data) : '—'} hint={stale(zones)} />
        <StatCard label="Registered sensors" value={sensors.data ? pageCount(sensors.data) : '—'} hint={stale(sensors)} />
        <StatCard label="Open suspected leaks" value={open ?? '—'}
          hint={stale(alerts) ?? (alerts.data ? `Latest alerts checked: ${alerts.data.data.length}` : undefined)} />
        <StatCard label="System health" value={health.value} hint={health.hint} />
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

      <div className="grid-two">
        <Card title="Suspected leak alerts">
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
    </>
  );
}
