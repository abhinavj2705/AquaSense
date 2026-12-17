import type { Alert, Reading, Sensor } from '../../shared/api/types.ts';

export const STATES = {
  blocked: 'Blockage or overflow risk',
  leak: 'Suspected leak',
  reporting: 'Reporting',
  quiet: 'No recent data',
  unlinked: 'Not connected',
} as const;
export type State = keyof typeof STATES;

/** How recently a reading must have arrived to count as reporting. */
export const RECENT_MS = 5 * 60_000;

/**
 * What is known about a map position: a sensor registered with the marker's id
 * links it. A registration alone says nothing about the device being connected.
 */
export function markerState(id: string, sensors: Sensor[], alerts: Alert[], readings: Reading[], now = Date.now()) {
  const sensor = sensors.find((s) => s.deviceId === id);
  if (!sensor) return { state: 'unlinked' as State, sensor, alert: undefined, reading: undefined };
  const open = alerts.filter((a) => a.sensorId === sensor.id && a.status !== 'resolved');
  const alert = open.find((a) => a.severity) ?? open[0]; // tank risks come first
  const reading = readings.find((r) => r.sensorId === sensor.id); // newest first
  const recent = !!reading?.ingestedAt && now - Date.parse(reading.ingestedAt) < RECENT_MS;
  const state: State = alert ? (alert.severity ? 'blocked' : 'leak') : recent ? 'reporting' : 'quiet';
  return { state, sensor, alert, reading };
}
