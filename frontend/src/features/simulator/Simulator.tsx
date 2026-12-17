import { api } from '../../shared/api/index.ts';
import type { Sensor, Zone } from '../../shared/api/types.ts';
import { Field } from '../../shared/components/CreateForm.tsx';
import { SimulatedTag } from './SimulatedTag.tsx';
import { Async, Card, EmptyState, PageHeader, Table } from '../../shared/components/ui.tsx';
import { formatNumber, formatTime } from '../../shared/lib/format.ts';
import { MODES, settingsForZone, type LogEntry, type Mode, type Settings } from './simulator.ts';
import { useApi } from '../../shared/lib/useApi.ts';
import { simulator, useSimulator } from './useSimulator.ts';

const NUMBERS: { key: Exclude<keyof Settings, 'mode' | 'hasTank'>; label: string; min: number; max: number }[] = [
  { key: 'normalFlow', label: 'Normal flow (L/min)', min: 0, max: 1_000_000 },
  { key: 'highFlow', label: 'High flow (L/min)', min: 0, max: 1_000_000 },
  { key: 'normalPressure', label: 'Normal pressure (bar)', min: 0, max: 10_000 },
  { key: 'lowPressure', label: 'Low pressure (bar)', min: 0, max: 10_000 },
  { key: 'variationPct', label: 'Random variation (±%)', min: 0, max: 50 },
  { key: 'intervalSeconds', label: 'Seconds between readings', min: 1, max: 3600 },
  { key: 'maxReadings', label: 'Stop after (readings)', min: 1, max: 1000 },
];

function Controls({ sensors, zones }: { sensors: Sensor[]; zones: Zone[] }) {
  const sim = useSimulator();
  const stopped = sim.status === 'stopped';

  function choose(deviceId: string) {
    const sensor = sensors.find((s) => s.deviceId === deviceId);
    const zone = zones.find((z) => z.id === sensor?.zoneId);
    const limits = zone ? settingsForZone(zone.expectedFlowRate, zone.expectedPressure) : {};
    simulator.configure({ ...limits, hasTank: !!sensor?.tank }, deviceId);
  }

  return (
    <Card title="Controls">
      <div className="fields">
        <Field label="Registered sensor">
          <select value={sim.deviceId} disabled={!stopped} onChange={(e) => choose(e.target.value)}>
            <option value="" disabled>Choose a sensor</option>
            {sensors.map((s) => (
              <option key={s.id} value={s.deviceId}>{s.name} · {s.deviceId} · {s.zoneName}</option>
            ))}
          </select>
        </Field>
        <Field label="Mode (can change while running)">
          <select value={sim.settings.mode} onChange={(e) => simulator.configure({ mode: e.target.value as Mode })}>
            {Object.entries(MODES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
      </div>
      {['blockage', 'tank-rising', 'overflow'].includes(sim.settings.mode) && sim.deviceId && !sim.settings.hasTank && (
        <p className="notice">This sensor has no tank configured, so no tank alert will be raised. Choose one that does.</p>
      )}
      {/* Keyed so the inputs pick up the defaults of a newly chosen sensor. */}
      <div className="fields" key={sim.deviceId}>
        {NUMBERS.map((n) => (
          <Field key={n.key} label={n.label}>
            <input
              type="number" step="any" min={n.min} max={n.max}
              defaultValue={sim.settings[n.key]}
              onChange={(e) => {
                const value = e.target.valueAsNumber;
                if (value >= n.min && value <= n.max) simulator.configure({ [n.key]: value });
              }}
            />
          </Field>
        ))}
      </div>
      <div className="actions">
        {stopped && <button disabled={!sim.deviceId} onClick={simulator.start}>Start</button>}
        {sim.status === 'running' && <button onClick={simulator.pause}>Pause</button>}
        {sim.status === 'paused' && <button onClick={simulator.resume}>Resume</button>}
        {!stopped && <button onClick={simulator.stop}>Stop</button>}
        {!stopped && (
          <button disabled={sim.busy || sim.stored === 0} onClick={() => void simulator.resendLast()}>
            Resend last (duplicate test)
          </button>
        )}
      </div>
      <p className="muted" role="status">
        <strong>{sim.status}</strong> · {sim.stored} stored this run · {sim.ticks} of {sim.settings.maxReadings} readings
        {sim.busy && ' · sending…'}
      </p>
      {sim.notice && <p className="notice critical" role="alert">▲ {sim.notice}</p>}
    </Card>
  );
}

const RESULT = {
  stored: ['good', '✓ Stored'],
  duplicate: ['neutral', '• Duplicate'],
  conflict: ['warning', '! Conflict'],
  failed: ['critical', '▲ Failed'],
  dropout: ['neutral', '• Dropout'],
} as const satisfies Record<LogEntry['outcome'], readonly [string, string]>;

export function Simulator() {
  const sim = useSimulator();
  const sensors = useApi(() => api.sensors({ limit: 100 }));
  const zones = useApi(() => api.zones({ limit: 100 }));

  return (
    <>
      <PageHeader title="Sensor simulator" subtitle="Stands in for an ESP32 by calling POST /api/sensors/readings">
        <SimulatedTag />
      </PageHeader>
      <Async result={sensors}>
        {({ data }) =>
          data.length === 0 ? (
            <Card>
              <EmptyState title="No registered sensors" hint="A sensor belongs to a zone, so create a zone first." />
              <p className="state"><a href="#/zones">Create a zone</a> · <a href="#/sensors">Register a sensor</a></p>
            </Card>
          ) : (
            <Async result={zones}>{(z) => <Controls sensors={data} zones={z.data} />}</Async>
          )
        }
      </Async>
      <Card title="Latest generated readings">
        {sim.log.length === 0 ? (
          <EmptyState title="Nothing sent yet" hint="The backend decides what is abnormal, usually alerting on the third abnormal reading in a row." />
        ) : (
          <Table
            rows={sim.log.map((entry) => ({ ...entry, id: String(entry.key) }))}
            columns={[
              { header: 'Source', cell: () => <SimulatedTag /> },
              { header: 'Time', cell: (e) => formatTime(e.at) },
              { header: 'Result', cell: (e) => <span className={`badge ${RESULT[e.outcome][0]}`}>{RESULT[e.outcome][1]}</span> },
              { header: 'Backend said', cell: (e) => <span className={e.anomalous ? 'abnormal' : undefined}>{e.message}</span> },
              { header: 'Flow (L/min)', cell: (e) => (e.reading ? formatNumber(e.reading.flowRate) : '—') },
              { header: 'Pressure (bar)', cell: (e) => (e.reading ? formatNumber(e.reading.pressure) : '—') },
            ]}
          />
        )}
      </Card>
    </>
  );
}
