import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flatten, focusOn, nearestSegment, project, segments, START } from '../src/features/map/geometry.ts';
import { tankStatuses } from '../src/features/tanks/tanks.ts';

const map = JSON.parse(readFileSync(new URL('../../backend/assets/network-map.json', import.meta.url), 'utf8'));
const close = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 1e-6, `${a} != ${b}`));

test('the supplied map keeps its pipelines and point ids', () => {
  assert.deepEqual([map.main.length, map.sub.length, map.markers.length], [3, 12, 23]);
  const all = segments(map.main, map.sub);
  for (const s of all) assert.ok(s.points.length > 1 && s.points.flat().every(Number.isFinite), s.id);
  close(flatten(map.main[0]).at(0)!, [152, 387]);
  close(flatten(map.main[0]).at(-1)!, [704, 112]);
});

test('seen from straight above, the 3D camera reproduces the flat drawing exactly', () => {
  const top = { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0 };
  close(project(top, map.width, map.height, [152, 387]), [152, 387]);
  close(project(focusOn(START, map.width, map.height, [152, 387], 2), map.width, map.height, [152, 387]), [map.width / 2, map.height / 2]);
});

test('a point belongs to the line drawn closest to it', () => {
  const all = segments(['M0 0 L100 0'], ['M0 50 L100 50']);
  assert.equal(nearestSegment([20, 4], all)!.id, 'main-1');
  assert.equal(nearestSegment([20, 40], all)!.name, 'Branch 1');
});

test('a tank shows the server severity and admits missing data', () => {
  const sensor = { id: 's', tank: { warningPct: 70, criticalPct: 85, emergencyPct: 95 } } as never;
  const [empty] = tankStatuses([sensor], [], []);
  assert.deepEqual([empty!.level, empty!.severity], [null, 'normal']);
  const [high] = tankStatuses([sensor], [{ sensorId: 's', tankLevelPct: 99 } as never], []);
  assert.equal(high!.severity, 'normal', 'one high reading is not an alert');
});
