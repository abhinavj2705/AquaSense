import { useUser } from '../auth/AuthGate.tsx';
import { canCreateZone } from '../../shared/lib/access.ts';
import { api } from '../../shared/api/index.ts';
import type { ZoneStatus } from '../../shared/api/types.ts';
import { CreateForm, Field } from '../../shared/components/CreateForm.tsx';
import { Async, Badge, Card, EmptyState, PageHeader, Table } from '../../shared/components/ui.tsx';
import { formatNumber } from '../../shared/lib/format.ts';
import { useApi } from '../../shared/lib/useApi.ts';

export function Zones() {
  const { role } = useUser();
  const zones = useApi(() => api.zones({ limit: 100 }));
  const sensors = useApi(() => api.sensors({ limit: 100 }));

  const associated = (zoneId: string) => {
    if (!sensors.data) return sensors.error ? 'Unavailable' : '…';
    const names = sensors.data.data.filter((s) => s.zoneId === zoneId).map((s) => s.name);
    if (names.length) return names.join(', ');
    return sensors.data.meta.nextCursor ? 'None in the first 100' : 'None';
  };

  return (
    <>
      <PageHeader title="Zones" subtitle="Pipeline zones, their limits and sensors">
        <button onClick={() => { zones.refresh(); sensors.refresh(); }}>Refresh</button>
      </PageHeader>
      <Async result={zones}>
        {({ data, meta }) => (
          <Card>
            {data.length === 0 ? (
              <EmptyState title="No zones yet" hint="Add your first zone below." />
            ) : (
              <Table
                rows={data}
                columns={[
                  { header: 'Name', cell: (z) => z.name },
                  { header: 'Status', cell: (z) => <Badge status={z.status} tone={z.status === 'active' ? 'good' : undefined} /> },
                  { header: 'Flow (L/min)', cell: (z) => `${formatNumber(z.expectedFlowRate?.min)} – ${formatNumber(z.expectedFlowRate?.max)}` },
                  { header: 'Pressure (bar)', cell: (z) => `${formatNumber(z.expectedPressure?.min)} – ${formatNumber(z.expectedPressure?.max)}` },
                  { header: 'Sensors', cell: (z) => associated(z.id) },
                ]}
              />
            )}
            <p className="muted">
              These are the configured ranges. Once a sensor has a baseline, its own limit can be tighter.
              {meta.nextCursor && ' Showing the newest 100 zones.'}
            </p>
          </Card>
        )}
      </Async>
      {canCreateZone(role) && <CreateForm
        title="Add a zone"
        submitLabel="Create zone"
        onCreate={async (v) => {
          const { data } = await api.createZone({
            name: v.name!,
            description: v.description || undefined,
            expectedFlowRate: { min: Number(v.flowMin), max: Number(v.flowMax), unit: 'L/min' },
            expectedPressure: { min: Number(v.pressureMin), max: Number(v.pressureMax), unit: 'bar' },
            status: v.status as ZoneStatus,
          });
          zones.refresh();
          return `Zone "${data.name}" created.`;
        }}
      >
        <Field label="Name"><input name="name" required maxLength={120} /></Field>
        <Field label="Description (optional)"><input name="description" maxLength={500} /></Field>
        <Field label="Minimum flow (L/min)"><input name="flowMin" type="number" min="0" step="any" required /></Field>
        <Field label="Maximum flow (L/min)"><input name="flowMax" type="number" min="0" step="any" required /></Field>
        <Field label="Minimum pressure (bar)"><input name="pressureMin" type="number" min="0" step="any" required /></Field>
        <Field label="Maximum pressure (bar)"><input name="pressureMax" type="number" min="0" step="any" required /></Field>
        <Field label="Status">
          <select name="status" defaultValue="active">
            <option>active</option><option>inactive</option><option>maintenance</option>
          </select>
        </Field>
      </CreateForm>}
    </>
  );
}
