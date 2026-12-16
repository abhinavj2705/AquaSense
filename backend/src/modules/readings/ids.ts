import { createHash } from 'node:crypto';

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Deterministic reading id, scoped to the resolved sensor document. A retry
 * with the same `clientReadingId` maps to the same document whether the client
 * identified the sensor by `sensorId` or `deviceId`.
 */
export function readingDocumentId(sensorId: string, clientReadingId: string): string {
  return `rdg_${sha256(`client:${sensorId}:${clientReadingId}`).slice(0, 40)}`;
}

export function detectionEventId(readingId: string): string {
  return `evt_${sha256(`event:${readingId}`).slice(0, 40)}`;
}

export function suspectedAlertId(eventId: string): string {
  return `alt_${sha256(`alert:${eventId}`).slice(0, 40)}`;
}
