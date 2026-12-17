import { useState, useSyncExternalStore } from 'react';
import { api } from '../../shared/api/index.ts';
import type { AlertStatus } from '../../shared/api/types.ts';
import { ActionMessage, AlertButtons, reasonText } from './AlertParts.tsx';
import { Async, Badge, Card, EmptyState, PageHeader, Table } from '../../shared/components/ui.tsx';
import { formatTime } from '../../shared/lib/format.ts';
import { shortId } from './alertActions.ts';
import { hashStore } from '../../shared/lib/hash.ts';
import { useAlertActions } from './useAlertActions.ts';
import { useApi } from '../../shared/lib/useApi.ts';
import { AlertDetail } from './AlertDetail.tsx';
import { KIND_LABELS, SEVERITY_LABELS } from './kinds.ts';

const FILTERS: (AlertStatus | 'all')[] = ['all', 'active', 'acknowledged', 'resolved'];

function AlertList() {
  const result = useApi(() => api.alerts({ limit: 100 }));
  const sensors = useApi(() => api.sensors({ limit: 100 }));
  const zones = useApi(() => api.zones({ limit: 100 }));
  const actions = useAlertActions(result.refresh);
  const [filter, setFilter] = useState<AlertStatus | 'all'>('all');

  const sensorName = (id: string) => sensors.data?.data.find((s) => s.id === id)?.name;
  const zoneName = (id: string) => zones.data?.data.find((z) => z.id === id)?.name ?? shortId(id);

  return (
    <>
      <PageHeader title="Alerts" subtitle="Leaks, blockages and tank risks. All suspected until inspected.">
        {FILTERS.map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>
        ))}
        <button onClick={result.refresh}>Refresh</button>
      </PageHeader>
      <ActionMessage actions={actions} />
      <Async result={result}>
        {({ data, meta }) => {
          // shortcut: filters the latest 100 in the browser; use ?status= (needs the index) beyond that.
          const rows = data.filter((a) => filter === 'all' || a.status === filter);
          return (
            <Card>
              {rows.length === 0 ? (
                <EmptyState
                  title={filter === 'all' ? 'No alerts' : `No ${filter} alerts`}
                  hint="Alerts appear when the backend suspects a problem."
                />
              ) : (
                <Table
                  rows={rows}
                  columns={[
                    { header: 'Alert ID', cell: (a) => <a href={`#/alerts/${a.id}`} title={a.id}><code>{shortId(a.id)}</code></a> },
                    { header: 'Status', cell: (a) => <Badge status={a.status} /> },
                    { header: 'Actions', cell: (a) => <AlertButtons alert={a} actions={actions} /> },
                    { header: 'Type', cell: (a) => `${KIND_LABELS[a.kind]}${a.severity ? ` (${SEVERITY_LABELS[a.severity]})` : ''} · ${reasonText(a.reasons)}` },
                    { header: 'Sensor', cell: (a) => (sensorName(a.sensorId) ? `${sensorName(a.sensorId)} (${a.deviceId})` : a.deviceId) },
                    { header: 'Pipeline zone', cell: (a) => zoneName(a.zoneId) },
                    { header: 'Created', cell: (a) => formatTime(a.createdAt) },
                    { header: 'Detection event', cell: (a) => (a.detectionEventId ? <code title={a.detectionEventId}>{shortId(a.detectionEventId)}</code> : '—') },
                  ]}
                />
              )}
              {meta.nextCursor && <p className="muted">Showing the newest 100 alerts.</p>}
            </Card>
          );
        }}
      </Async>
    </>
  );
}

export function Alerts() {
  const id = useSyncExternalStore(hashStore.subscribe, hashStore.get).split('/')[2];
  return id ? <AlertDetail key={id} id={id} /> : <AlertList />;
}
