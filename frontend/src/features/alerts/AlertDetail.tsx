import type { ReactNode } from 'react';
import { api } from '../../shared/api/index.ts';
import type { Alert } from '../../shared/api/types.ts';
import { ActionMessage, AlertButtons, reasonText } from './AlertParts.tsx';
import { SimulatedTag } from '../simulator/SimulatedTag.tsx';
import { Async, Badge, Card, EmptyState, PageHeader, Table } from '../../shared/components/ui.tsx';
import { formatNumber, formatTime } from '../../shared/lib/format.ts';
import { isSimulated } from '../simulator/simulator.ts';
import { useAlertActions } from './useAlertActions.ts';
import { useApi } from '../../shared/lib/useApi.ts';
import { ADVICE, KIND_LABELS, SEVERITY_LABELS, why } from './kinds.ts';

function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="facts">
      {items.map(([term, value]) => (
        <div key={term}>
          <dt className="muted">{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The reading that raised the alert, if it is still among the sensor's latest 100. */
function TriggeringReading({ alert }: { alert: Alert }) {
  const readings = useApi(() => api.readings({ sensorId: alert.sensorId, limit: 100 }), alert.sensorId);
  return (
    <Card title="Triggering reading">
      <Async result={readings}>
        {({ data }) => {
          const reading = data.find((r) => r.id === alert.readingId);
          return reading ? (
            <Facts
              items={[
                ['Source', isSimulated(reading.clientReadingId) ? <SimulatedTag /> : 'Device'],
                ['Flow', `${formatNumber(reading.flowRate)} ${reading.flowUnit}`],
                ['Pressure', `${formatNumber(reading.pressure)} ${reading.pressureUnit}`],
                ['Received', formatTime(reading.ingestedAt)],
                ['Recorded by device', formatTime(reading.recordedAt)],
                ['Reading ID', <code>{reading.id}</code>],
              ]}
            />
          ) : (
            <EmptyState
              title="Reading not in the latest 100"
              hint="The values measured when the alert was raised are shown above."
            />
          );
        }}
      </Async>
    </Card>
  );
}

function LinkedEvents({ alert }: { alert: Alert }) {
  const events = useApi(() => api.events({ limit: 100 }));
  return (
    <Card title="Detection events">
      <Async result={events}>
        {({ data }) => {
          const linked = data.filter((e) => e.alertId === alert.id);
          return linked.length === 0 ? (
            <EmptyState title="No linked events in the latest 100" hint={`Originating event: ${alert.detectionEventId}`} />
          ) : (
            <Table
              rows={linked}
              columns={[
                { header: 'Event ID', cell: (e) => <code>{e.id}</code> },
                { header: 'Relation', cell: (e) => (e.id === alert.detectionEventId ? 'Raised this alert' : 'Added while it was open') },
                { header: 'Status', cell: (e) => <Badge status={e.status} /> },
                { header: 'Reason', cell: (e) => reasonText(e.reasons) },
                { header: 'Recorded', cell: (e) => formatTime(e.createdAt) },
              ]}
            />
          );
        }}
      </Async>
    </Card>
  );
}

export function AlertDetail({ id }: { id: string }) {
  // The API has no single-alert endpoint, so look it up in the latest page.
  const alerts = useApi(() => api.alerts({ limit: 100 }));
  const sensors = useApi(() => api.sensors({ limit: 100 }));
  const zones = useApi(() => api.zones({ limit: 100 }));
  const actions = useAlertActions(alerts.refresh);

  return (
    <>
      <PageHeader title="Alert details" subtitle="Not confirmed. Inspect on site before drawing conclusions.">
        <a href="#/alerts">← All alerts</a>
        <button onClick={alerts.refresh}>Refresh</button>
      </PageHeader>
      <ActionMessage actions={actions} />
      <Async result={alerts}>
        {({ data }) => {
          const alert = data.find((a) => a.id === id);
          if (!alert) {
            return (
              <Card>
                <EmptyState title="Alert not found" hint="It is not among the latest 100 alerts." />
              </Card>
            );
          }
          const sensor = sensors.data?.data.find((s) => s.id === alert.sensorId);
          const zone = zones.data?.data.find((z) => z.id === alert.zoneId);
          return (
            <>
              <Card title="Alert">
                <Facts
                  items={[
                    ['Alert ID', <code>{alert.id}</code>],
                    ['Type', KIND_LABELS[alert.kind]],
                    ...(alert.severity ? [['Severity', SEVERITY_LABELS[alert.severity]] as [string, string]] : []),
                    ...(alert.tankLevelPct === null ? [] : [['Tank level', `${formatNumber(alert.tankLevelPct)}%`] as [string, string]]),
                    ['Status', <Badge status={alert.status} />],
                    ['Sensor', sensor ? `${sensor.name} (${alert.deviceId})` : alert.deviceId],
                    ['Pipeline zone', zone?.name ?? <code>{alert.zoneId}</code>],
                    ['Reason', reasonText(alert.reasons)],
                    ['Created', formatTime(alert.createdAt)],
                    ['Acknowledged', formatTime(alert.acknowledgedAt)],
                    ['Resolved', formatTime(alert.resolvedAt)],
                  ]}
                />
                <p><strong>Why:</strong> {why(alert)}</p>
                <p><strong>What to do:</strong> {ADVICE[alert.kind]}</p>
                <AlertButtons alert={alert} actions={actions} />
              </Card>
              <Card title="What the backend measured">
                <Facts
                  items={[
                    ['Flow', `${formatNumber(alert.observed.flowRate)} L/min (limit ${formatNumber(alert.thresholds.flowHigh)})`],
                    ['Pressure', `${formatNumber(alert.observed.pressure)} bar (minimum ${formatNumber(alert.thresholds.pressureLow)})`],
                    ['Abnormal readings in a row', alert.streak],
                    ['Baseline flow', alert.baseline.flow === null ? '—' : `${formatNumber(alert.baseline.flow)} L/min`],
                    ['Baseline pressure', alert.baseline.pressure === null ? '—' : `${formatNumber(alert.baseline.pressure)} bar`],
                    ['Baseline source', `${alert.baseline.source.replaceAll('_', ' ')} (${alert.baseline.samples} samples)`],
                  ]}
                />
              </Card>
              <TriggeringReading alert={alert} />
              <LinkedEvents alert={alert} />
            </>
          );
        }}
      </Async>
    </>
  );
}
