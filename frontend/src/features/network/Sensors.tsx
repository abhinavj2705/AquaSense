import { useUser } from '../auth/AuthGate.tsx';
import { canCreateSensor } from '../../shared/lib/access.ts';
import { api } from '../../shared/api/index.ts';
import type { Sensor, SensorType } from '../../shared/api/types.ts';
import { CreateForm, Field } from '../../shared/components/CreateForm.tsx';
import { LastSeen } from '../../shared/components/LastSeen.tsx';
import { Async, Badge, Card, EmptyState, PageHeader, Table, type Column } from '../../shared/components/ui.tsx';
import { REGISTRATION } from '../../shared/lib/format.ts';
import { useApi } from '../../shared/lib/useApi.ts';

const columns: Column<Sensor>[] = [
  { header: 'Name', cell: (s) => s.name },
  { header: 'Device ID', cell: (s) => s.deviceId },
  { header: 'Sensor ID', cell: (s) => <code title={s.id}>{s.id.slice(0, 10)}…</code> },
  { header: 'Zone', cell: (s) => s.zoneName },
  { header: 'Type', cell: (s) => s.type },
  { header: 'Tank', cell: (s) => (s.tank ? `${s.tank.warningPct} / ${s.tank.criticalPct} / ${s.tank.emergencyPct}%` : '—') },
  { header: 'Registration', cell: (s) => <Badge status={s.status} tone="neutral" label={REGISTRATION[s.status]} /> },
  { header: 'Last seen', cell: (s) => <LastSeen at={s.lastSeenAt} /> },
];

export function Sensors() {
  const { role } = useUser();
  const sensors = useApi(() => api.sensors({ limit: 100 }));
  const zones = useApi(() => api.zones({ limit: 100 }));
  const options = zones.data?.data ?? [];

  return (
    <>
      <PageHeader title="Sensors" subtitle="Registered devices and when they last reported">
        <button onClick={() => { sensors.refresh(); zones.refresh(); }}>Refresh</button>
      </PageHeader>
      <Async result={sensors}>
        {({ data, meta }) => (
          <Card>
            {data.length === 0 ? (
              <EmptyState title="No sensors yet" hint="Register your first sensor below." />
            ) : (
              <Table rows={data} columns={columns} />
            )}
            <p className="muted">
              Registration is a setting on the record, not a connection check. “Last seen” is when data last arrived.
              {meta.nextCursor && ' Showing the first 100 sensors.'}
            </p>
          </Card>
        )}
      </Async>
      {canCreateSensor(role) && <CreateForm
        title="Register a sensor"
        submitLabel="Register sensor"
        onCreate={async (v) => {
          const { data } = await api.createSensor({
            deviceId: v.deviceId!,
            name: v.name!,
            zoneId: v.zoneId!,
            type: v.type as SensorType,
            ...(v.warningPct && {
              tank: {
                warningPct: Number(v.warningPct),
                criticalPct: Number(v.criticalPct),
                emergencyPct: Number(v.emergencyPct),
                ...(v.capacityLitres && { capacityLitres: Number(v.capacityLitres) }),
              },
            }),
          });
          sensors.refresh();
          return `Sensor "${data.name}" registered.`;
        }}
      >
        <Field label="Device ID"><input name="deviceId" required maxLength={100} /></Field>
        <Field label="Name"><input name="name" required maxLength={120} /></Field>
        <Field label="Zone">
          <select name="zoneId" required defaultValue="">
            <option value="" disabled>
              {zones.error ? 'Zones could not be loaded' : options.length ? 'Choose a zone' : 'Create a zone first'}
            </option>
            {options.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
        </Field>
        <Field label="Type">
          <select name="type" defaultValue="combined">
            <option>combined</option><option>flow</option><option>pressure</option>
          </select>
        </Field>
        <Field label="Tank warning level % (only for a tank)"><input name="warningPct" type="number" min={1} max={100} /></Field>
        <Field label="Tank critical level %"><input name="criticalPct" type="number" min={1} max={100} /></Field>
        <Field label="Tank emergency level %"><input name="emergencyPct" type="number" min={1} max={100} /></Field>
        <Field label="Tank capacity in litres (if known)"><input name="capacityLitres" type="number" min={1} /></Field>
      </CreateForm>}
    </>
  );
}
