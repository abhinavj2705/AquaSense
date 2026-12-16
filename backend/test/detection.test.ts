import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase-admin/firestore';
import type { PipelineZone } from '../src/types/domain';
import {
  BASELINE_MIN_SAMPLES,
  calculateBaseline,
  calculateThresholds,
  evaluateDetection,
} from '../src/modules/readings/detection';
import type {
  DetectionState,
  PriorReadingSnapshot,
  ReadingObservation,
} from '../src/modules/readings/types';

const NOW = Date.parse('2026-12-16T12:00:00.000Z');

const zone: PipelineZone = {
  id: 'zone-1',
  name: 'Zone One',
  description: null,
  expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
  expectedPressure: { min: 1, max: 4, unit: 'bar' },
  status: 'active',
  sensorCount: 1,
  createdAt: null,
  updatedAt: null,
};

function prior(flowRate: number, pressure: number, anomalous = false): PriorReadingSnapshot {
  return { id: `prior-${flowRate}-${pressure}-${anomalous}`, flowRate, pressure, baselineEligible: !anomalous, zoneId: 'zone-1', ingestedAtMs: NOW };
}

function reading(flowRate: number, pressure: number): ReadingObservation {
  return {
    id: 'reading-current',
    sensorId: 'sensor-1',
    deviceId: 'DEV-1',
    zoneId: 'zone-1',
    zoneName: 'Zone One',
    flowRate,
    pressure,
  };
}

function state(overrides: Partial<DetectionState> = {}): DetectionState {
  return {
    sensorId: 'sensor-1',
    zoneId: 'zone-1',
    consecutiveAnomalies: 0,
    episode: null,
    reference: null,
    lastReadingId: null,
    lastReadingAt: null,
    lastAnomalyAt: null,
    lastEventId: null,
    lastEventAlertId: null,
    activeAlertId: null,
    lastAlertAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function evaluate(
  flowRate: number,
  pressure: number,
  options: {
    priorReadings?: PriorReadingSnapshot[];
    state?: DetectionState | null;
    activeAlert?: { id: string; status: 'active' | 'acknowledged' | 'resolved' } | null;
    nowMs?: number;
    cooldownMs?: number;
  } = {},
) {
  return evaluateDetection({
    reading: reading(flowRate, pressure),
    zone,
    priorReadings: options.priorReadings ?? [],
    state: options.state ?? null,
    activeAlert: options.activeAlert ?? null,
    nowMs: options.nowMs ?? NOW,
    cooldownMs: options.cooldownMs ?? 10 * 60 * 1000,
    baselineMaxAgeMs: 24 * 60 * 60 * 1000,
  });
}

test('baseline requires at least three normal prior readings', () => {
  const two = calculateBaseline([prior(20, 3), prior(21, 3.1)]);
  assert.equal(two.source, 'zone');
  assert.equal(two.flow, null);
  assert.equal(two.pressure, null);
  assert.equal(two.samples, 2);

  const three = calculateBaseline([prior(20, 3), prior(21, 3.1), prior(19, 2.9)]);
  assert.equal(three.source, 'recent_normal');
  assert.equal(three.flow, 20);
  assert.equal(three.pressure, 3);
  assert.equal(three.samples, BASELINE_MIN_SAMPLES);
});

test('baseline ignores prior anomalous readings and uses the median', () => {
  const baseline = calculateBaseline([
    prior(20, 3),
    prior(21, 3.1),
    prior(22, 3.2),
    prior(500, 0.1, true),
  ]);
  assert.equal(baseline.source, 'recent_normal');
  assert.equal(baseline.flow, 21);
  assert.equal(baseline.pressure, 3.1);
  assert.equal(baseline.samples, 3);
});

test('zone thresholds are used when no reliable baseline exists', () => {
  const thresholds = calculateThresholds(zone, {
    flow: null,
    pressure: null,
    samples: 2,
    source: 'zone',
  });
  assert.deepEqual(thresholds, { flowHigh: 50, pressureLow: 1 });
});

test('approved threshold formulas are applied to a reliable baseline', () => {
  const thresholds = calculateThresholds(zone, {
    flow: 20,
    pressure: 4,
    samples: 3,
    source: 'recent_normal',
  });
  assert.equal(thresholds.flowHigh, Math.min(50, 20 * 1.25));
  assert.equal(thresholds.pressureLow, Math.max(1, 4 * 0.85));
});

test('the current reading is excluded from its own baseline', () => {
  const decision = evaluate(100, 0.5, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
  });
  assert.equal(decision.detection.baseline.samples, 3);
  assert.equal(decision.detection.baseline.flow, 20);
  assert.equal(decision.detection.baseline.pressure, 3);
  assert.equal(decision.detection.thresholds.flowHigh, 25);
  assert.equal(decision.detection.thresholds.pressureLow, 2.55);
  assert.deepEqual(decision.detection.reasons, ['HIGH_FLOW', 'LOW_PRESSURE']);
});

test('a normal reading resets the consecutive anomaly streak', () => {
  const decision = evaluate(20, 3, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
    state: state({ consecutiveAnomalies: 2, lastEventId: 'evt-old', lastEventAlertId: 'alt-old' }),
  });
  assert.equal(decision.detection.anomalous, false);
  assert.equal(decision.detection.streak, 0);
  assert.equal(decision.state.lastEventId, null);
  assert.equal(decision.event, null);
  assert.equal(decision.alert, null);
});

test('one abnormal reading does not create an event or alert', () => {
  const decision = evaluate(40, 3, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
  });
  assert.equal(decision.detection.anomalous, true);
  assert.equal(decision.detection.streak, 1);
  assert.equal(decision.event, null);
  assert.equal(decision.alert, null);
  assert.equal(decision.state.consecutiveAnomalies, 1);
});

test('two consecutive anomalies do not create an event or alert', () => {
  const decision = evaluate(40, 3, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
    state: state({ consecutiveAnomalies: 1 }),
  });
  assert.equal(decision.detection.streak, 2);
  assert.equal(decision.event, null);
  assert.equal(decision.alert, null);
});

test('three consecutive anomalies create one event and one suspected alert', () => {
  const decision = evaluate(40, 3, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
    state: state({ consecutiveAnomalies: 2 }),
  });
  assert.equal(decision.detection.streak, 3);
  assert.ok(decision.event);
  assert.ok(decision.alert);
  assert.equal(decision.event.status, 'linked');
  assert.equal(decision.event.alertId, decision.alert.id);
  assert.equal(decision.alert.kind, 'suspected_leak');
  assert.equal(decision.alert.confirmed, false);
  assert.deepEqual(decision.alert.reasons, ['HIGH_FLOW']);
  assert.equal(decision.state.activeAlertId, decision.alert.id);
  assert.equal(decision.state.lastEventAlertId, decision.alert.id);
});

test('high flow uses the baseline multiplier and strict comparison', () => {
  const atThreshold = evaluate(25, 3, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
  });
  assert.equal(atThreshold.detection.reasons.includes('HIGH_FLOW'), false);

  const aboveThreshold = evaluate(25.01, 3, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
  });
  assert.equal(aboveThreshold.detection.reasons.includes('HIGH_FLOW'), true);
});

test('low pressure uses the baseline multiplier and strict comparison', () => {
  const atThreshold = evaluate(20, 2.55, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
  });
  assert.equal(atThreshold.detection.reasons.includes('LOW_PRESSURE'), false);

  const belowThreshold = evaluate(20, 2.54, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
  });
  assert.equal(belowThreshold.detection.reasons.includes('LOW_PRESSURE'), true);
});

test('an active alert suppresses a new alert for a new event', () => {
  const active = { id: 'alt-active', status: 'active' as const };
  const decision = evaluate(40, 3, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
    state: state({ consecutiveAnomalies: 2, activeAlertId: 'alt-active' }),
    activeAlert: active,
  });
  assert.ok(decision.event);
  assert.equal(decision.alert, null);
  assert.equal(decision.event.status, 'linked');
  assert.equal(decision.event.alertId, 'alt-active');
  assert.equal(decision.alertSuppressedReason, 'active_alert');
  assert.equal(decision.state.activeAlertId, 'alt-active');
});

test('cooldown suppresses an alert and a later anomaly can create it', () => {
  const lastAlertAt = Timestamp.fromMillis(NOW - 60_000);
  const duringCooldown = evaluate(40, 3, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
    state: state({ consecutiveAnomalies: 2, lastAlertAt }),
    nowMs: NOW,
    cooldownMs: 10 * 60 * 1000,
  });
  assert.ok(duringCooldown.event);
  assert.equal(duringCooldown.alert, null);
  assert.equal(duringCooldown.event.status, 'suppressed');
  assert.equal(duringCooldown.alertSuppressedReason, 'cooldown');

  const afterCooldown = evaluate(40, 3, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
    state: state({
      consecutiveAnomalies: 3,
      lastEventId: duringCooldown.event.id,
      lastAlertAt,
    }),
    nowMs: NOW + 11 * 60 * 1000,
    cooldownMs: 10 * 60 * 1000,
  });
  assert.equal(afterCooldown.event, null);
  assert.ok(afterCooldown.eventUpdate);
  assert.ok(afterCooldown.alert);
  assert.equal(afterCooldown.eventUpdate.id, duringCooldown.event.id);
  assert.equal(afterCooldown.eventUpdate.status, 'linked');
  assert.equal(afterCooldown.eventUpdate.suppressionReason, null);
});

test('one alert per event is enforced after the event exists', () => {
  const decision = evaluate(40, 3, {
    priorReadings: [prior(20, 3), prior(20, 3), prior(20, 3)],
    state: state({
      consecutiveAnomalies: 5,
      lastEventId: 'evt-existing',
      lastEventAlertId: 'alt-existing',
      activeAlertId: null,
    }),
  });
  assert.equal(decision.event, null);
  assert.equal(decision.alert, null);
  assert.equal(decision.eventUpdate, null);
  assert.equal(decision.state.lastEventAlertId, 'alt-existing');
});
