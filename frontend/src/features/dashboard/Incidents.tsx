import type { Alert, Sensor } from '../../shared/api/types.ts';
import { formatAge } from '../../shared/lib/format.ts';
import { KIND_LABELS, SEVERITY_LABELS } from '../alerts/kinds.ts';
import { RECENT_MS } from '../map/marker.ts';

const URGENCY = { emergency: 4, critical: 3, warning: 1, normal: 0 };
const rank = (a: Alert) => (a.severity ? URGENCY[a.severity] : 2);

/** Open incidents, most urgent first. The one thing on the dashboard meant to shout. */
export function Incidents({ alerts }: { alerts: Alert[] }) {
  const open = alerts.filter((a) => a.status !== 'resolved').sort((a, b) => rank(b) - rank(a)).slice(0, 3);
  if (open.length === 0) return <p className="notice good">No open incidents among the latest alerts.</p>;
  return (
    <ul className="incidents" aria-label="Open incidents">
      {open.map((a) => (
        <li key={a.id} className={rank(a) >= 3 ? 'urgent' : ''}>
          <span className={`severity ${a.severity ?? 'warning'}`}>{a.severity ? SEVERITY_LABELS[a.severity] : 'Suspected'}</span>
          <strong>{KIND_LABELS[a.kind]}</strong>
          <span className="muted">{a.deviceId} · {formatAge(a.createdAt)} · {a.status}</span>
          <a href={`#/alerts/${a.id}`}>Review →</a>
        </li>
      ))}
    </ul>
  );
}

/** Whether data is arriving, which is all that can be known without a device heartbeat. */
export function sensorHealth(sensors: Sensor[], now = Date.now()) {
  const reporting = sensors.filter((s) => s.lastSeenAt && now - Date.parse(s.lastSeenAt) < RECENT_MS).length;
  const never = sensors.filter((s) => !s.lastSeenAt).length;
  return [
    { label: 'Reporting (last 5 min)', value: reporting },
    { label: 'No recent data', value: sensors.length - reporting - never, warn: true },
    { label: 'Awaiting first reading', value: never },
  ];
}
