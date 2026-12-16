import { useState } from 'react';
import { api } from '../../shared/api/index.ts';
import type { DetectionEvent, Reading, Sensor, Zone } from '../../shared/api/types.ts';
import { reasonText } from '../alerts/AlertParts.tsx';
import { CountChart, LineChart } from '../../shared/components/charts.tsx';
import { Field } from '../../shared/components/CreateForm.tsx';
import { SimulatedTag } from '../simulator/SimulatedTag.tsx';
import { Async, Badge, Card, EmptyState, PageHeader, StatCard, Table } from '../../shared/components/ui.tsx';
import {
  bucketCounts, estimateExcess, loadHistory, MAX_PAGES, PERIODS, resolvePeriod, summariseZones,
  type History, type Period,
} from './analytics.ts';
import { formatNumber, formatTime } from '../../shared/lib/format.ts';
import { isSimulated } from '../simulator/simulator.ts';
import { useApi } from '../../shared/lib/useApi.ts';

interface Filters {
  zoneId: string;
  sensorId: string;
  period: Period;
  from: string;
  to: string;
}

const GAPS: [number, string][] = [[30_000, '30 seconds'], [60_000, '1 minute'], [300_000, '5 minutes'], [3_600_000, '1 hour']];

async function load(filters: Filters) {
  const window = resolvePeriod(filters.period, filters.from, filters.to);
  if ('error' in window) throw new Error(window.error);
  const query = { zoneId: filters.zoneId, sensorId: filters.sensorId, limit: 100 };
  const [readings, events] = await Promise.all([
    loadHistory<Reading>((cursor) => api.readings({ ...query, cursor }), (r) => r.ingestedAt, window),
    loadHistory<DetectionEvent>((cursor) => api.events({ ...query, cursor }), (e) => e.createdAt, window),
  ]);
  return { readings, events };
}

function Coverage({ history, noun }: { history: History<unknown>; noun: string }) {
  if (history.complete) return null;
  return (
    <div className="banner critical" role="status">
      ▲ Partial period: only the newest {MAX_PAGES * 100} {noun} are loaded, back to{' '}
      {formatTime(history.oldest === null ? null : new Date(history.oldest).toISOString())}. Narrow the filters.
    </div>
  );
}

function SensorCharts({ readings, sensorName, gapMs }: {
  readings: Reading[];
  sensorName: (id: string) => string;
  gapMs: number;
}) {
  const [chosen, setChosen] = useState('');
  const ids = [...new Set(readings.map((r) => r.sensorId))];
  const sensorId = ids.includes(chosen) ? chosen : ids[0]!;
  // Readings arrive newest first.
  const series = readings.filter((r) => r.sensorId === sensorId).reverse();
  const thresholds = series.at(-1)?.detection?.thresholds;
  const excess = estimateExcess(series, gapMs);
  const simulated = series.filter((r) => isSimulated(r.clientReadingId)).length;
  const points = (key: 'flowRate' | 'pressure') =>
    series.map((r) => ({ label: formatTime(r.ingestedAt), t: Date.parse(r.ingestedAt!), value: r[key] }));

  return (
    <>
      <p className="muted">
        {ids.length > 1 ? (
          <label>
            Sensor shown{' '}
            <select value={sensorId} onChange={(e) => setChosen(e.target.value)}>
              {ids.map((id) => <option key={id} value={id}>{sensorName(id)}</option>)}
            </select>
          </label>
        ) : (
          sensorName(sensorId)
        )}{' '}
        · {series.length} measured readings {simulated > 0 && <><SimulatedTag /> {simulated} of them</>}
      </p>
      <div className="grid-two">
        <Card title="Flow-rate history · measured (L/min)">
          <LineChart title="Flow rate" unit="L/min" points={points('flowRate')} gapMs={gapMs}
            limit={thresholds && { value: thresholds.flowHigh, label: 'Latest limit' }} />
        </Card>
        <Card title="Pressure history · measured (bar)">
          <LineChart title="Pressure" unit="bar" points={points('pressure')} gapMs={gapMs}
            limit={thresholds && { value: thresholds.pressureLow, label: 'Latest minimum' }} />
        </Card>
      </div>
      <Card title="Estimated water loss · calculated, not measured">
        {excess.flagged === 0 ? (
          <EmptyState title="Nothing to estimate" hint="No reading of this sensor was flagged for high flow in this period." />
        ) : (
          <>
            <div className="grid-cards">
              <StatCard label="Estimated excess volume" value={`≈ ${formatNumber(Math.round(excess.litres))} L`} hint="An estimate, not a meter value" />
              <StatCard label="Time covered" value={`${formatNumber(excess.minutes)} min`} hint={`${excess.flagged} high-flow readings`} />
            </div>
            {excess.usedLimit > 0 && (
              <p className="muted">
                {excess.usedLimit} readings had no baseline yet and were compared with the higher limit, which lowers the estimate.
              </p>
            )}
          </>
        )}
        <details>
          <summary className="muted">How this is calculated and what it cannot tell you</summary>
          <p>Sum over readings the backend flagged as high flow: (measured flow − baseline flow) × minutes until the next reading.</p>
          <ul className="notes">
            <li>Assumes flow above this sensor’s baseline is lost water. Real demand, such as firefighting or a new consumer, looks the same.</li>
            <li>Assumes flow stays constant between readings, counting at most the silence limit chosen above. The last reading counts no time.</li>
            <li>Misses leaks that only lower pressure, leaks too small to be flagged, and leaks already present when the baseline was learned.</li>
            <li>Sensors are estimated separately; adding sensors on the same pipe would count water twice.</li>
          </ul>
        </details>
      </Card>
    </>
  );
}

function Results({ filters, sensors, zones, gapMs }: {
  filters: Filters;
  sensors: Sensor[];
  zones: Zone[];
  gapMs: number;
}) {
  // Loaded on demand: a long period takes many requests, so there is no polling.
  const result = useApi(() => load(filters), JSON.stringify(filters), 0);
  const sensorName = (id: string) => sensors.find((s) => s.id === id)?.name ?? id.slice(0, 8);
  const zoneName = (id: string) => zones.find((z) => z.id === id)?.name ?? id;

  return (
    <>
      <p><button onClick={result.refresh}>Reload history</button></p>
      <Async result={result}>
        {({ readings, events }) => {
          const counts = bucketCounts(readings.items);
          return (
            <>
              <Coverage history={readings} noun="readings" />
              {readings.items.length === 0 ? (
                <Card><EmptyState title="No readings in this period" hint="Choose a longer period or different filters." /></Card>
              ) : (
                <>
                  <SensorCharts readings={readings.items} sensorName={sensorName} gapMs={gapMs} />
                  <Card title="Readings over time · stored readings per slot">
                    <CountChart
                      slots={counts.buckets.map((b) => ({
                        label: formatTime(new Date(b.start).toISOString()), normal: b.normal, abnormal: b.abnormal,
                      }))}
                    />
                  </Card>
                  <Card title="Zone monitoring">
                    <Table
                      rows={summariseZones(readings.items)}
                      columns={[
                        { header: 'Zone', cell: (z) => z.name },
                        { header: 'Sensors reporting', cell: (z) => z.sensors },
                        { header: 'Readings', cell: (z) => z.readings },
                        { header: 'Abnormal', cell: (z) => `${z.abnormal} (${formatNumber((z.abnormal / z.readings) * 100)}%)` },
                        { header: 'Events', cell: (z) => `${events.items.filter((e) => e.zoneId === z.id).length}${events.complete ? '' : '+'}` },
                        { header: 'Last reading', cell: (z) => formatTime(new Date(z.lastAt).toISOString()) },
                      ]}
                    />
                  </Card>
                </>
              )}
              <Coverage history={events} noun="events" />
              <Card title="Suspected leak event history">
                {events.items.length === 0 ? (
                  <EmptyState title="No suspected leak events" hint="None recorded for these filters." />
                ) : (
                  <div className="table-wrap short">
                    <Table
                      rows={events.items}
                      columns={[
                        { header: 'Recorded', cell: (e) => formatTime(e.createdAt) },
                        { header: 'Sensor', cell: (e) => sensorName(e.sensorId) },
                        { header: 'Zone', cell: (e) => zoneName(e.zoneId) },
                        { header: 'Reason', cell: (e) => reasonText(e.reasons) },
                        { header: 'Flow (L/min)', cell: (e) => formatNumber(e.observed.flowRate) },
                        { header: 'Pressure (bar)', cell: (e) => formatNumber(e.observed.pressure) },
                        { header: 'Status', cell: (e) => <Badge status={e.status} /> },
                        { header: 'Alert', cell: (e) => (e.alertId ? <a href={`#/alerts/${e.alertId}`}>View</a> : '—') },
                      ]}
                    />
                  </div>
                )}
              </Card>
            </>
          );
        }}
      </Async>
    </>
  );
}

export function Analytics() {
  const sensors = useApi(() => api.sensors({ limit: 100 }));
  const zones = useApi(() => api.zones({ limit: 100 }));
  const [filters, setFilters] = useState<Filters>({ zoneId: '', sensorId: '', period: '1h', from: '', to: '' });
  const [gapMs, setGapMs] = useState(60_000);
  const patch = (change: Partial<Filters>) => setFilters((old) => ({ ...old, ...change }));
  const window = resolvePeriod(filters.period, filters.from, filters.to);
  const inZone = sensors.data?.data.filter((s) => !filters.zoneId || s.zoneId === filters.zoneId) ?? [];

  return (
    <>
      <PageHeader title="Analytics" subtitle="Stored readings and suspected leak history" />
      <Card>
        <div className="fields">
          <Field label="Pipeline zone">
            {/* Changing zone clears the sensor, so the two can never contradict. */}
            <select value={filters.zoneId} onChange={(e) => patch({ zoneId: e.target.value, sensorId: '' })}>
              <option value="">All zones</option>
              {zones.data?.data.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
            </select>
          </Field>
          <Field label="Sensor">
            <select value={filters.sensorId} onChange={(e) => patch({ sensorId: e.target.value })}>
              <option value="">All sensors</option>
              {inZone.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.zoneName}</option>)}
            </select>
          </Field>
          <Field label="Time period">
            <select value={filters.period} onChange={(e) => patch({ period: e.target.value as Period })}>
              {Object.entries(PERIODS).map(([value, [label]]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
          <Field label="Silence limit (chart gaps and estimate)">
            <select value={gapMs} onChange={(e) => setGapMs(Number(e.target.value))}>
              {GAPS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
          {filters.period === 'custom' && (
            <>
              <Field label="From"><input type="datetime-local" value={filters.from} onChange={(e) => patch({ from: e.target.value })} /></Field>
              <Field label="To"><input type="datetime-local" value={filters.to} onChange={(e) => patch({ to: e.target.value })} /></Field>
            </>
          )}
        </div>
        {(sensors.error || zones.error) && <p className="notice critical" role="alert">▲ Filter lists could not be loaded.</p>}
      </Card>
      {'error' in window ? (
        <div className="banner critical" role="alert">▲ {window.error}</div>
      ) : (
        <Results filters={filters} sensors={sensors.data?.data ?? []} zones={zones.data?.data ?? []} gapMs={gapMs} />
      )}
    </>
  );
}
