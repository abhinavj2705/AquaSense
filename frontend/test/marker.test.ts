import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markerState } from '../src/features/map/marker.ts';

test('a marker only claims what the records show', () => {
  const now = Date.parse('2026-01-01T12:00:00Z');
  const sensors = [{ id: 's1', deviceId: 'K-02', status: 'online' }] as never;
  const at = (time: string) => [{ sensorId: 's1', ingestedAt: time }] as never;
  assert.equal(markerState('K-03', sensors, [], [], now).state, 'unlinked');
  assert.equal(markerState('K-02', sensors, [], [], now).state, 'quiet');
  assert.equal(markerState('K-02', sensors, [], at('2026-01-01T11:59:00Z'), now).state, 'reporting');
  assert.equal(markerState('K-02', sensors, [], at('2026-01-01T11:00:00Z'), now).state, 'quiet');
  const alert = (status: string) => [{ sensorId: 's1', status }] as never;
  assert.equal(markerState('K-02', sensors, alert('active'), [], now).state, 'leak');
  assert.equal(markerState('K-02', sensors, alert('resolved'), [], now).state, 'quiet');
});
