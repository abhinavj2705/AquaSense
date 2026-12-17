import { api } from '../../shared/api/index.ts';
import type { Alert, Reading, Sensor } from '../../shared/api/types.ts';
import { useApi } from '../../shared/lib/useApi.ts';
import { LineChart } from '../../shared/components/charts.tsx';
import { Card } from '../../shared/components/ui.tsx';
import { formatNumber, formatTime } from '../../shared/lib/format.ts';
import { SEVERITY_LABELS } from '../alerts/kinds.ts';
import { tankStatuses } from './tanks.ts';

/** Water level of every configured tank, with its thresholds and history. */
export function Tanks({ sensors, alerts }: { sensors: Sensor[]; alerts: Alert[] }) {
  const tanks = sensors.filter((s) => s.tank);
  if (tanks.length === 0) return null;
  return (
    <>
      <h2>Holding tanks</h2>
      <div className="grid-two">
        {tanks.map((s) => <TankCard key={s.id} sensor={s} alerts={alerts} />)}
      </div>
    </>
  );
}

/** Loads its own history, so other sensors' readings cannot crowd it out. */
function TankCard({ sensor, alerts }: { sensor: Sensor; alerts: Alert[] }) {
  const own = useApi(() => api.readings({ sensorId: sensor.id, limit: 30 }), sensor.id);
  const readings: Reading[] = own.data?.data ?? [];
  const t = tankStatuses([sensor], readings, alerts)[0]!;
  return (
          <Card title={t.sensor.name}>
            <p className="row">
              <span className={`severity ${t.severity}`}>{SEVERITY_LABELS[t.severity]}</span>
              <span className="muted">{t.sensor.zoneName}</span>
            </p>
            <div
              className={`level ${t.severity}`}
              role="meter"
              aria-label="Water level"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={t.level ?? undefined}
              aria-valuetext={t.level === null ? 'Awaiting telemetry' : `${t.level}%`}
            >
              <span style={{ width: `${t.level ?? 0}%` }} />
              {[t.config.warningPct, t.config.criticalPct, t.config.emergencyPct].map((at) => (
                <i key={at} style={{ left: `${at}%` }} title={`${at}%`} />
              ))}
            </div>
            <p>
              <strong>{t.level === null ? 'Awaiting telemetry' : `${formatNumber(t.level)}% full`}</strong>
              {t.config.capacityLitres !== undefined && ` · configured capacity ${formatNumber(t.config.capacityLitres)} L`}
            </p>
            <p className="muted">
              Warning {t.config.warningPct}% · Critical {t.config.criticalPct}% · Emergency {t.config.emergencyPct}%
              {t.latest && (
                <>
                  <br />In {formatNumber(t.latest.flowRate)} L/min · Downstream{' '}
                  {t.latest.downstreamFlowRate === null ? 'not available' : `${formatNumber(t.latest.downstreamFlowRate)} L/min`}
                  <br />Last reading {formatTime(t.latest.ingestedAt)}
                </>
              )}
            </p>
            {t.history.length > 1 && (
              <LineChart title="Water level" unit="%" points={t.history.map((r) => ({ label: formatTime(r.ingestedAt), value: r.tankLevelPct! }))}
                limit={{ value: t.config.criticalPct, label: 'Critical' }} />
            )}
            {t.alert && <p><a href={`#/alerts/${t.alert.id}`}>Open the alert →</a></p>}
          </Card>
  );
}
