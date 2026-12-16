import { Timestamp } from 'firebase-admin/firestore';
import type {
  AlertSuppressionReason,
  AnomalyReason,
  DetectionBaseline,
  DetectionThresholds,
  PipelineZone,
  ReadingDetection,
  ReadingOutcome,
} from '../../types/domain';
import { detectionEventId, suspectedAlertId } from './ids';
import type {
  ActiveAlertSnapshot,
  AnchoredReference,
  DetectionDecision,
  DetectionEventDraft,
  DetectionEventUpdate,
  DetectionState,
  EpisodeSnapshot,
  PriorReadingSnapshot,
  ReadingObservation,
  SuspectedAlertDraft,
} from './types';

/** Three consecutive anomalous readings are required before a suspected leak. */
export const DETECTION_STREAK_THRESHOLD = 3;

/** Baseline is the median of up to this many recent normal readings. */
export const BASELINE_WINDOW = 10;

/** A baseline needs at least this many normal prior readings to be reliable. */
export const BASELINE_MIN_SAMPLES = 3;

/** First, cheap look at history. Older normals are searched only if needed. */
export const BASELINE_QUERY_LIMIT = BASELINE_WINDOW * 2;

/** A reading teaches the baseline only this close to the anchored reference. */
export const REFERENCE_FLOW_BAND = 1.125;
export const REFERENCE_PRESSURE_BAND = 0.925;
/** Absorbs floating-point error so the band edges are inclusive. */
const BAND_TOLERANCE = 1e-9;

/** Device clocks may be slightly ahead of the server; cap the tolerated skew. */
export const MAX_RECORDED_AT_FUTURE_SKEW_MS = 5 * 60 * 1000;

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle] as number;
  }
  return ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

function eligibleSamples(
  readings: readonly PriorReadingSnapshot[],
  cutoffMs: number,
  zoneId?: string,
): PriorReadingSnapshot[] {
  return readings.filter(
    (reading) =>
      reading.baselineEligible &&
      reading.ingestedAtMs >= cutoffMs &&
      (zoneId === undefined || reading.zoneId === zoneId),
  );
}

/** Band check for a normal reading. Without a reference every one qualifies. */
export function isBaselineEligible(
  flowRate: number,
  pressure: number,
  reference: { flow: number; pressure: number } | null,
): boolean {
  return (
    !reference ||
    (flowRate <= reference.flow * REFERENCE_FLOW_BAND + BAND_TOLERANCE &&
      pressure >= reference.pressure * REFERENCE_PRESSURE_BAND - BAND_TOLERANCE)
  );
}

/** The stored reference, unless it belongs to another zone or has expired. */
function validReference(
  state: DetectionState | null,
  zoneId: string,
  cutoffMs: number,
): AnchoredReference | null {
  const reference = state?.reference;
  return reference &&
    reference.zoneId === zoneId &&
    reference.lastQualifiedAt.toMillis() >= cutoffMs
    ? reference
    : null;
}

/** The frozen values of the running anomaly episode, if there is one. */
function runningSnapshot(state: DetectionState | null, zoneId: string): EpisodeSnapshot | null {
  return state && state.consecutiveAnomalies > 0 && state.zoneId === zoneId ? state.episode : null;
}

/** Too few samples for a median: a valid reference stands in for it. */
function withReferenceFallback(
  computed: DetectionBaseline,
  reference: AnchoredReference | null,
): DetectionBaseline {
  return computed.source === 'zone' && reference
    ? {
        flow: reference.flow,
        pressure: reference.pressure,
        samples: computed.samples,
        source: 'anchored_reference',
      }
    : computed;
}

/**
 * Whether normal readings older than the newest-20 window must be fetched: a
 * new baseline is needed, the window holds too few eligible samples, and there
 * can be eligible readings beyond it.
 */
export function needsOlderBaselineSamples(
  window: readonly PriorReadingSnapshot[],
  state: DetectionState | null,
  zoneId: string,
  cutoffMs: number,
): boolean {
  const oldest = window[window.length - 1];
  return (
    !runningSnapshot(state, zoneId) &&
    window.length === BASELINE_QUERY_LIMIT &&
    oldest !== undefined &&
    oldest.ingestedAtMs >= cutoffMs &&
    eligibleSamples(window, cutoffMs, zoneId).length < BASELINE_MIN_SAMPLES
  );
}

/**
 * Baseline is derived only from prior readings marked `baselineEligible`. The current reading is never passed into this function, so it can
 * never influence its own thresholds.
 *
 * `priorReadings` must be newest-first. Samples ingested before `cutoffMs` are
 * stale and ignored. With fewer than three eligible samples this returns a
 * `zone` baseline; the caller may substitute a valid anchored reference.
 */
export function calculateBaseline(
  priorReadings: readonly PriorReadingSnapshot[],
  cutoffMs: number = Number.NEGATIVE_INFINITY,
  zoneId?: string,
): DetectionBaseline {
  const normal = eligibleSamples(priorReadings, cutoffMs, zoneId).slice(0, BASELINE_WINDOW);

  if (normal.length < BASELINE_MIN_SAMPLES) {
    return {
      flow: null,
      pressure: null,
      samples: normal.length,
      source: 'zone',
    };
  }

  return {
    flow: median(normal.map((reading) => reading.flowRate)),
    pressure: median(normal.map((reading) => reading.pressure)),
    samples: normal.length,
    source: 'recent_normal',
  };
}

/**
 * Approved threshold formulas. When the baseline is unavailable, use the
 * configured zone thresholds directly.
 */
export function calculateThresholds(
  zone: PipelineZone,
  baseline: DetectionBaseline,
): DetectionThresholds {
  const baselineFlow = baseline.flow;
  const baselinePressure = baseline.pressure;
  const hasBaseline =
    baseline.source !== 'zone' &&
    baselineFlow !== null &&
    baselinePressure !== null;

  if (!hasBaseline) {
    return {
      flowHigh: zone.expectedFlowRate.max,
      pressureLow: zone.expectedPressure.min,
    };
  }

  return {
    flowHigh: Math.min(zone.expectedFlowRate.max, baselineFlow * 1.25),
    pressureLow: Math.max(zone.expectedPressure.min, baselinePressure * 0.85),
  };
}

export interface EvaluateDetectionArgs {
  reading: ReadingObservation;
  zone: PipelineZone;
  /**
   * Newest-first prior readings, excluding the current reading: the newest-20
   * window, or the older normal readings when that window was not enough.
   */
  priorReadings: readonly PriorReadingSnapshot[];
  state: DetectionState | null;
  activeAlert: ActiveAlertSnapshot | null;
  nowMs: number;
  cooldownMs: number;
  baselineMaxAgeMs: number;
}

export function outcomeOf(decision: DetectionDecision): ReadingOutcome {
  const { lastEventId, lastEventAlertId } = decision.state;
  return {
    detectionEventId: lastEventId,
    alertId: lastEventId ? lastEventAlertId : null,
    alertSuppressedReason: decision.alertSuppressedReason,
  };
}

/**
 * Pure detection state machine. No I/O and no process-global state.
 *
 * - Any abnormal reading increments the streak; a normal reading resets it.
 * - A detection event is created once per anomaly episode when the streak
 *   first reaches three.
 * - One alert per continuous anomaly episode. Acknowledging or resolving it
 *   does not end the episode; only a normal reading does.
 * - A new alert is suppressed while any alert for the sensor is active
 *   (active or acknowledged) or during the cooldown after the last alert.
 */
export function evaluateDetection(args: EvaluateDetectionArgs): DetectionDecision {
  const { reading, zone, priorReadings, nowMs, cooldownMs } = args;
  const now = Timestamp.fromMillis(nowMs);

  // State recorded in another zone says nothing about this one: no streak,
  // episode, reference, alert link or cooldown is carried over.
  const zoneChanged = args.state !== null && args.state.zoneId !== reading.zoneId;
  const state = zoneChanged ? null : args.state;
  const activeAlert = zoneChanged ? null : args.activeAlert;

  const previousStreak = Math.max(0, state?.consecutiveAnomalies ?? 0);

  // A running anomaly is judged against the values its first reading used, so
  // the normal history ageing out of the window cannot turn it "normal". This
  // includes the reading that ends it.
  const snapshot = runningSnapshot(state, reading.zoneId);
  const cutoffMs = nowMs - args.baselineMaxAgeMs;
  const storedReference = validReference(state, reading.zoneId, cutoffMs);
  const baseline =
    snapshot?.baseline ??
    withReferenceFallback(
      calculateBaseline(priorReadings, cutoffMs, reading.zoneId),
      storedReference,
    );
  const thresholds = snapshot?.thresholds ?? calculateThresholds(zone, baseline);

  const reasons: AnomalyReason[] = [];
  if (reading.flowRate > thresholds.flowHigh) {
    reasons.push('HIGH_FLOW');
  }
  if (reading.pressure < thresholds.pressureLow) {
    reasons.push('LOW_PRESSURE');
  }
  const anomalous = reasons.length > 0;

  const streak = anomalous ? previousStreak + 1 : 0;

  // Keep a valid reference; otherwise anchor one on a freshly computed baseline
  // (never on a running episode's frozen values).
  let reference = storedReference;
  const newestSample = eligibleSamples(priorReadings, cutoffMs, reading.zoneId)[0];
  if (!reference && !snapshot && newestSample && baseline.flow !== null && baseline.pressure !== null) {
    reference = {
      flow: baseline.flow,
      pressure: baseline.pressure,
      zoneId: reading.zoneId,
      establishedAt: now,
      lastQualifiedAt: Timestamp.fromMillis(newestSample.ingestedAtMs),
    };
  }
  const baselineEligible =
    !anomalous && isBaselineEligible(reading.flowRate, reading.pressure, reference);
  if (reference && baselineEligible && nowMs > reference.lastQualifiedAt.toMillis()) {
    reference = { ...reference, lastQualifiedAt: now };
  }

  const previousEventId = state?.lastEventId ?? null;
  const previousEventAlertId = state?.lastEventAlertId ?? null;
  const currentActiveAlertId =
    activeAlert && (activeAlert.status === 'active' || activeAlert.status === 'acknowledged')
      ? activeAlert.id
      : null;

  let eventId: string | null = null;
  let createEvent = false;
  if (anomalous && streak >= DETECTION_STREAK_THRESHOLD) {
    if (previousEventId) {
      eventId = previousEventId;
    } else {
      eventId = detectionEventId(reading.id);
      createEvent = true;
    }
  }

  let alertId: string | null = null;
  let createAlert = false;
  let suppressionReason: AlertSuppressionReason | null = null;

  if (anomalous && eventId) {
    if (previousEventAlertId) {
      // One alert per anomaly episode. A resolved alert is not recreated.
      alertId = previousEventAlertId;
      suppressionReason =
        currentActiveAlertId === previousEventAlertId ? 'active_alert' : 'episode_alert_resolved';
    } else if (currentActiveAlertId) {
      // An earlier alert still covers this sensor.
      alertId = currentActiveAlertId;
      suppressionReason = 'active_alert';
    } else if (
      state?.lastAlertAt &&
      nowMs - state.lastAlertAt.toMillis() < cooldownMs
    ) {
      suppressionReason = 'cooldown';
    } else {
      alertId = suspectedAlertId(eventId);
      createAlert = true;
    }
  }

  const detection: ReadingDetection = {
    anomalous,
    baselineEligible,
    reasons,
    streak,
    baseline,
    thresholds,
  };

  const observed = {
    flowRate: reading.flowRate,
    pressure: reading.pressure,
  };

  let event: DetectionEventDraft | null = null;
  if (createEvent && eventId) {
    event = {
      id: eventId,
      sensorId: reading.sensorId,
      deviceId: reading.deviceId,
      zoneId: reading.zoneId,
      status: alertId ? 'linked' : suppressionReason ? 'suppressed' : 'open',
      alertId,
      suppressionReason,
      reasons,
      observed,
      thresholds,
      baseline,
      streak,
      readingId: reading.id,
      createdAt: now,
      updatedAt: now,
    };
  }

  let eventUpdate: DetectionEventUpdate | null = null;
  if (!createEvent && eventId && createAlert && alertId) {
    eventUpdate = {
      id: eventId,
      alertId,
      status: 'linked',
      suppressionReason: null,
      updatedAt: now,
    };
  }

  let alert: SuspectedAlertDraft | null = null;
  if (createAlert && eventId && alertId) {
    alert = {
      id: alertId,
      sensorId: reading.sensorId,
      deviceId: reading.deviceId,
      zoneId: reading.zoneId,
      detectionEventId: eventId,
      status: 'active',
      kind: 'suspected_leak',
      confirmed: false,
      reasons,
      observed,
      thresholds,
      baseline,
      streak,
      readingId: reading.id,
      createdAt: now,
      updatedAt: now,
      acknowledgedAt: null,
      resolvedAt: null,
    };
  }

  const nextEventAlertId = eventId
    ? (createAlert ? alertId : (previousEventAlertId ?? currentActiveAlertId ?? alertId))
    : null;

  const nextState: DetectionState = {
    sensorId: reading.sensorId,
    zoneId: reading.zoneId,
    consecutiveAnomalies: streak,
    episode: anomalous ? { baseline, thresholds } : null,
    reference,
    lastReadingId: reading.id,
    lastReadingAt: now,
    lastAnomalyAt: anomalous ? now : (state?.lastAnomalyAt ?? null),
    lastEventId: eventId,
    lastEventAlertId: nextEventAlertId,
    activeAlertId: createAlert ? alertId : currentActiveAlertId,
    lastAlertAt: createAlert ? now : (state?.lastAlertAt ?? null),
    updatedAt: now,
  };

  return {
    detection,
    state: nextState,
    event,
    eventUpdate,
    alert,
    alertSuppressedReason: suppressionReason,
  };
}
