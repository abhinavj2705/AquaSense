import type { Alert, Reading, Sensor, TankSeverity } from '../../shared/api/types.ts';

const ORDER: TankSeverity[] = ['normal', 'warning', 'critical', 'emergency'];

/**
 * What is known about each configured tank. Severity is the server's: it comes
 * from the tank's open alerts, never from a single reading seen here.
 */
export function tankStatuses(sensors: Sensor[], readings: Reading[], alerts: Alert[]) {
  return sensors.flatMap((sensor) => {
    if (!sensor.tank) return [];
    // Newest first, as the API returns them.
    const history = readings.filter((r) => r.sensorId === sensor.id && r.tankLevelPct !== null);
    const open = alerts.filter((a) => a.sensorId === sensor.id && a.severity && a.status !== 'resolved');
    const alert = open.sort((a, b) => ORDER.indexOf(b.severity!) - ORDER.indexOf(a.severity!))[0];
    return [{
      sensor,
      config: sensor.tank,
      latest: history[0],
      level: history[0]?.tankLevelPct ?? null,
      history: [...history].reverse(),
      alert,
      severity: (alert?.severity ?? 'normal') as TankSeverity,
    }];
  });
}
