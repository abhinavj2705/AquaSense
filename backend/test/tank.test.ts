import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessTank, type TankSample } from '../src/modules/readings/tank';

const tank = { warningPct: 70, criticalPct: 85, emergencyPct: 95 };
/** Newest first. */
const run = (levels: (number | null)[], downstream: number | null = 20) =>
  assessTank(levels.map((l): TankSample => ({ flowRate: 20, tankLevelPct: l, downstreamFlowRate: downstream })), tank);

test('tank thresholds need three readings in a row', () => {
  assert.equal(run([90, 90]).severity, 'normal');
  assert.equal(run([96, 40, 40]).severity, 'normal', 'one spike is ignored');
  assert.equal(run([72, 71, 70]).severity, 'warning');
  assert.equal(run([86, 85, 85]).severity, 'critical');
  assert.equal(run([97, 96, 95]).severity, 'emergency');
  assert.equal(run([69, 69, 69]).severity, 'normal');
});

test('blockage with continued inflow escalates before overflow', () => {
  assert.deepEqual(run([40, 40, 40], 5), { severity: 'warning', reasons: ['FLOW_RESTRICTED'] });
  assert.deepEqual(run([76, 73, 70], 5), { severity: 'critical', reasons: ['TANK_HIGH', 'FLOW_RESTRICTED', 'TANK_RISING'] });
  assert.equal(run([97, 96, 95], 5).severity, 'emergency');
});

test('missing sensors are not guessed', () => {
  assert.equal(run([null, null, null], null).severity, 'normal');
  assert.deepEqual(run([80, 80, 80], null).reasons, ['TANK_HIGH']);
  assert.equal(run([40, 40, 40], 15).severity, 'normal', 'above the restriction ratio');
});

test('a disconnected sensor keeps nothing assumed', () => {
  assert.equal(assessTank([], tank).severity, 'normal');
});
