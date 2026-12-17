import { Timestamp } from 'firebase-admin/firestore';
import { HttpError } from '../../src/utils/httpError';
import type { Page } from '../../src/utils/pagination';
import { toIso } from '../../src/utils/firestore';
import type {
  DetectionEvent,
  PipelineZone,
  Reading,
  ReadingOutcome,
  Sensor,
  SuspectedAlert,
} from '../../src/types/domain';
import {
  BASELINE_QUERY_LIMIT,
  BASELINE_WINDOW,
  needsOlderBaselineSamples,
  MAX_RECORDED_AT_FUTURE_SKEW_MS,
  evaluateDetection,
  outcomeOf,
} from '../../src/modules/readings/detection';
import { readingDocumentId } from '../../src/modules/readings/ids';
import { eventAlertRelation } from '../../src/modules/detection-events/relation';
import type {
  DetectionEventDraft,
  DetectionEventUpdate,
  DetectionState,
  SuspectedAlertDraft,
} from '../../src/modules/readings/types';
import type {
  IngestReadingResult,
  ListReadingsParams,
  ReadingsService,
} from '../../src/modules/readings/service';
import type { IngestReadingInput } from '../../src/modules/readings/schema';
import type {
  DetectionEventsService,
  ListDetectionEventsParams,
} from '../../src/modules/detection-events/service';
import type {
  AlertsService,
  ListAlertsParams,
} from '../../src/modules/alerts/service';

export interface MemoryStore {
  zones: Map<string, PipelineZone>;
  sensors: Map<string, Sensor>;
  readings: Map<string, Reading>;
  states: Map<string, DetectionState>;
  events: Map<string, DetectionEvent>;
  alerts: Map<string, SuspectedAlert>;
}

export function newMemoryStore(): MemoryStore {
  return {
    zones: new Map(),
    sensors: new Map(),
    readings: new Map(),
    states: new Map(),
    events: new Map(),
    alerts: new Map(),
  };
}

export function makeZone(overrides: Partial<PipelineZone> = {}): PipelineZone {
  return {
    id: 'zone-1',
    name: 'Test Zone',
    description: null,
    expectedFlowRate: { min: 10, max: 50, unit: 'L/min' },
    expectedPressure: { min: 1, max: 4, unit: 'bar' },
    status: 'active',
    sensorCount: 1,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

export function makeSensor(overrides: Partial<Sensor> = {}): Sensor {
  return {
    id: 'sensor-1',
    tank: null,
    deviceId: 'DEV-1',
    name: 'Test Sensor',
    zoneId: 'zone-1',
    zoneName: 'Test Zone',
    type: 'combined',
    status: 'online',
    lastSeenAt: null,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function eventFromDraft(draft: DetectionEventDraft): DetectionEvent {
  return {
    id: draft.id,
    sensorId: draft.sensorId,
    deviceId: draft.deviceId,
    zoneId: draft.zoneId,
    status: draft.status,
    alertId: draft.alertId,
    alertRelation: eventAlertRelation(draft.alertId, draft.suppressionReason),
    suppressionReason: draft.suppressionReason,
    reasons: draft.reasons,
    observed: draft.observed,
    thresholds: draft.thresholds,
    baseline: draft.baseline,
    streak: draft.streak,
    readingId: draft.readingId,
    createdAt: toIso(draft.createdAt),
    updatedAt: toIso(draft.updatedAt),
  };
}

function alertFromDraft(draft: SuspectedAlertDraft): SuspectedAlert {
  return {
    severity: null,
    tankLevelPct: null,
    id: draft.id,
    sensorId: draft.sensorId,
    deviceId: draft.deviceId,
    zoneId: draft.zoneId,
    detectionEventId: draft.detectionEventId,
    status: draft.status,
    kind: draft.kind,
    confirmed: draft.confirmed,
    reasons: draft.reasons,
    observed: draft.observed,
    thresholds: draft.thresholds,
    baseline: draft.baseline,
    streak: draft.streak,
    readingId: draft.readingId,
    createdAt: toIso(draft.createdAt),
    updatedAt: toIso(draft.updatedAt),
    acknowledgedAt: null,
    resolvedAt: null,
  };
}

function applyEventUpdate(store: MemoryStore, update: DetectionEventUpdate): void {
  const event = store.events.get(update.id);
  if (!event) {
    throw new Error(`event ${update.id} is missing during event update`);
  }
  store.events.set(update.id, {
    ...event,
    alertId: update.alertId,
    alertRelation: eventAlertRelation(update.alertId, update.suppressionReason),
    status: update.status,
    suppressionReason: update.suppressionReason,
    updatedAt: toIso(update.updatedAt),
  });
}

function sortNewest<T>(items: readonly T[], getTime: (item: T) => string | null): T[] {
  return [...items].sort((a, b) => {
    const left = Date.parse(getTime(a) ?? '');
    const right = Date.parse(getTime(b) ?? '');
    return (Number.isFinite(right) ? right : 0) - (Number.isFinite(left) ? left : 0);
  });
}

function pageAfter<T extends { id: string }>(
  items: readonly T[],
  limit: number,
  cursor: string | null,
  invalidCursor: () => HttpError,
  matches: (item: T) => boolean = () => true,
): Page<T> {
  let start = 0;
  if (cursor) {
    const index = items.findIndex((item) => item.id === cursor);
    if (index < 0) {
      throw invalidCursor();
    }
    start = index + 1;
  }
  const remaining = items.slice(start).filter(matches);
  const slice = remaining.slice(0, limit);
  const hasMore = remaining.length > limit;
  const last = slice[slice.length - 1];
  return {
    data: slice,
    nextCursor: hasMore && last ? last.id : null,
  };
}

/**
 * In-memory reference implementation of the reading/detection pipeline.
 * It uses the same pure evaluator and deterministic ids as production, and
 * serialises per-sensor ingestion to emulate a Firestore transaction.
 */
export class MemoryPipeline {
  readonly store: MemoryStore;
  readonly cooldownMs: number;
  private readonly clock: () => number;
  private readonly outcomes = new Map<string, ReadingOutcome>();
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(options: {
    store?: MemoryStore;
    cooldownMs?: number;
    clock?: () => number;
  } = {}) {
    this.store = options.store ?? newMemoryStore();
    this.cooldownMs = options.cooldownMs ?? 10 * 60 * 1000;
    this.clock = options.clock ?? (() => Date.now());
  }

  addZone(zone: PipelineZone = makeZone()): PipelineZone {
    this.store.zones.set(zone.id, zone);
    return zone;
  }

  addSensor(sensor: Sensor = makeSensor()): Sensor {
    this.store.sensors.set(sensor.id, sensor);
    return sensor;
  }

  private withSensorLock<T>(sensorId: string, work: () => Promise<T> | T): Promise<T> {
    const previous = this.locks.get(sensorId) ?? Promise.resolve();
    const next = previous.then(work, work);
    this.locks.set(
      sensorId,
      next.then(
        () => undefined,
        () => undefined,
      ),
    );
    return next;
  }

  private resolveSensor(input: IngestReadingInput): Sensor {
    if (input.sensorId) {
      const sensor = this.store.sensors.get(input.sensorId);
      if (!sensor) {
        throw new HttpError(404, 'SENSOR_NOT_FOUND', `Sensor ${input.sensorId} does not exist`);
      }
      return sensor;
    }
    const deviceId = input.deviceId as string;
    for (const sensor of this.store.sensors.values()) {
      if (sensor.deviceId === deviceId) {
        return sensor;
      }
    }
    throw new HttpError(
      404,
      'SENSOR_NOT_FOUND',
      `Sensor with deviceId "${deviceId}" does not exist`,
    );
  }

  async ingest(input: IngestReadingInput): Promise<IngestReadingResult> {
    const sensor = this.resolveSensor(input);
    const zone = this.store.zones.get(sensor.zoneId);
    if (!zone) {
      throw new HttpError(
        404,
        'ZONE_NOT_FOUND',
        `Pipeline zone ${sensor.zoneId} does not exist`,
      );
    }

    const nowMs = this.clock();
    if (input.recordedAt) {
      const recordedMs = Date.parse(input.recordedAt);
      if (!Number.isFinite(recordedMs)) {
        throw new HttpError(400, 'INVALID_TIMESTAMP', 'recordedAt must be a valid timestamp');
      }
      if (recordedMs > nowMs + MAX_RECORDED_AT_FUTURE_SKEW_MS) {
        throw new HttpError(400, 'INVALID_TIMESTAMP', 'recordedAt must not be in the future');
      }
    }

    return this.withSensorLock(sensor.id, () => {
      const readingId = readingDocumentId(sensor.id, input.clientReadingId);
      const existing = this.store.readings.get(readingId);
      if (existing) {
        return {
          reading: existing,
          duplicate: true,
          ...(this.outcomes.get(readingId) as ReadingOutcome),
          eventCreated: false,
          alertCreated: false,
          detection: existing.detection,
        };
      }

      const history = sortNewest(
        [...this.store.readings.values()].filter((reading) => reading.sensorId === sensor.id),
        (reading) => reading.ingestedAt,
      ).map((reading) => ({
        id: reading.id,
        flowRate: reading.flowRate,
        pressure: reading.pressure,
        baselineEligible: reading.detection?.baselineEligible === true,
        zoneId: reading.zoneId,
        ingestedAtMs: Date.parse(reading.ingestedAt ?? ''),
      }));

      const state = this.store.states.get(sensor.id) ?? null;
      const baselineMaxAgeMs = 7 * 24 * 60 * 60 * 1000;
      const cutoffMs = nowMs - baselineMaxAgeMs;
      let priorReadings = history.slice(0, BASELINE_QUERY_LIMIT);
      if (needsOlderBaselineSamples(priorReadings, state, sensor.zoneId, cutoffMs)) {
        priorReadings = history
          .filter(
            (reading) =>
              reading.baselineEligible &&
              reading.zoneId === sensor.zoneId &&
              reading.ingestedAtMs >= cutoffMs,
          )
          .slice(0, BASELINE_WINDOW);
      }
      const activeAlert = state?.activeAlertId
        ? this.store.alerts.get(state.activeAlertId)
        : undefined;
      const decision = evaluateDetection({
        reading: {
          id: readingId,
          sensorId: sensor.id,
          deviceId: sensor.deviceId,
          zoneId: sensor.zoneId,
          zoneName: sensor.zoneName,
          flowRate: input.flowRate,
          pressure: input.pressure,
        },
        zone,
        priorReadings,
        state,
        activeAlert:
          activeAlert &&
          (activeAlert.status === 'active' || activeAlert.status === 'acknowledged')
            ? { id: activeAlert.id, status: activeAlert.status }
            : null,
        nowMs,
        cooldownMs: this.cooldownMs,
        baselineMaxAgeMs,
      });

      const reading: Reading = {
        tankLevelPct: null,
        downstreamFlowRate: null,
        id: readingId,
        sensorId: sensor.id,
        deviceId: sensor.deviceId,
        zoneId: sensor.zoneId,
        zoneName: sensor.zoneName,
        flowRate: input.flowRate,
        pressure: input.pressure,
        flowUnit: 'L/min',
        pressureUnit: 'bar',
        recordedAt: input.recordedAt ?? null,
        ingestedAt: new Date(nowMs).toISOString(),
        clientReadingId: input.clientReadingId,
        detection: decision.detection,
      };

      const outcome = outcomeOf(decision);
      this.outcomes.set(readingId, outcome);
      this.store.readings.set(readingId, reading);
      this.store.states.set(sensor.id, decision.state);
      this.store.sensors.set(sensor.id, {
        ...sensor,
        lastSeenAt: reading.ingestedAt,
        updatedAt: reading.ingestedAt,
      });
      if (decision.event) {
        this.store.events.set(decision.event.id, eventFromDraft(decision.event));
      }
      if (decision.eventUpdate) {
        applyEventUpdate(this.store, decision.eventUpdate);
      }
      if (decision.alert) {
        this.store.alerts.set(decision.alert.id, alertFromDraft(decision.alert));
      }

      return {
        reading,
        duplicate: false,
        ...outcome,
        eventCreated: decision.event !== null,
        alertCreated: decision.alert !== null,
        detection: decision.detection,
      };
    });
  }

  /** Injectable adapter for the readings endpoints. */
  get readingsService(): ReadingsService {
    return {
      ingest: (input) => this.ingest(input),
      list: (params) => this.listReadings(params),
    };
  }

  /** Injectable adapter for the detection-event endpoints. */
  get detectionEventsService(): DetectionEventsService {
    return {
      list: (params) => this.listEvents(params),
    };
  }

  /** Injectable adapter for the alert endpoints. */
  get alertsService(): AlertsService {
    return {
      list: (params) => this.listAlerts(params),
      acknowledge: (id) => this.acknowledge(id),
      resolve: (id) => this.resolve(id),
    };
  }

  async listReadings(params: ListReadingsParams): Promise<Page<Reading>> {
    let items = [...this.store.readings.values()];
    if (params.sensorId) {
      items = items.filter((reading) => reading.sensorId === params.sensorId);
    }
    if (params.zoneId) {
      items = items.filter((reading) => reading.zoneId === params.zoneId);
    }
    const sorted = sortNewest(items, (reading) => reading.ingestedAt);
    if (params.cursor) {
      const cursor = sorted.find((reading) => reading.id === params.cursor);
      if (!cursor) {
        throw new HttpError(400, 'INVALID_CURSOR', 'Cursor does not reference an existing reading');
      }
      if (params.sensorId && cursor.sensorId !== params.sensorId) {
        throw new HttpError(400, 'INVALID_CURSOR', 'Cursor does not match the sensor filter');
      }
      if (params.zoneId && cursor.zoneId !== params.zoneId) {
        throw new HttpError(400, 'INVALID_CURSOR', 'Cursor does not match the zone filter');
      }
    }
    return pageAfter(sorted, params.limit, params.cursor, () =>
      new HttpError(400, 'INVALID_CURSOR', 'Cursor does not reference an existing reading'),
    );
  }

  async listEvents(params: ListDetectionEventsParams): Promise<Page<DetectionEvent>> {
    let items = [...this.store.events.values()];
    if (params.sensorId) {
      items = items.filter((event) => event.sensorId === params.sensorId);
    }
    if (params.zoneId) {
      items = items.filter((event) => event.zoneId === params.zoneId);
    }
    const sorted = sortNewest(items, (event) => event.createdAt);
    return pageAfter(sorted, params.limit, params.cursor, () =>
      new HttpError(400, 'INVALID_CURSOR', 'Cursor does not reference an existing event'),
      (event) => !params.status || event.status === params.status,
    );
  }

  async listAlerts(params: ListAlertsParams): Promise<Page<SuspectedAlert>> {
    let items = [...this.store.alerts.values()];
    if (params.sensorId) {
      items = items.filter((alert) => alert.sensorId === params.sensorId);
    }
    if (params.zoneId) {
      items = items.filter((alert) => alert.zoneId === params.zoneId);
    }
    const sorted = sortNewest(items, (alert) => alert.createdAt);
    return pageAfter(sorted, params.limit, params.cursor, () =>
      new HttpError(400, 'INVALID_CURSOR', 'Cursor does not reference an existing alert'),
      (alert) => !params.status || alert.status === params.status,
    );
  }

  async acknowledge(id: string): Promise<SuspectedAlert> {
    const alert = this.store.alerts.get(id);
    if (!alert) {
      throw new HttpError(404, 'ALERT_NOT_FOUND', `Alert ${id} does not exist`);
    }
    if (alert.status === 'resolved') {
      throw new HttpError(409, 'ALERT_NOT_ACTIVE', 'A resolved alert cannot be acknowledged');
    }
    if (alert.status === 'acknowledged') {
      return alert;
    }
    const now = new Date(this.clock()).toISOString();
    const updated: SuspectedAlert = {
      ...alert,
      status: 'acknowledged',
      acknowledgedAt: now,
      updatedAt: now,
    };
    this.store.alerts.set(id, updated);
    return updated;
  }

  async resolve(id: string): Promise<SuspectedAlert> {
    const alert = this.store.alerts.get(id);
    if (!alert) {
      throw new HttpError(404, 'ALERT_NOT_FOUND', `Alert ${id} does not exist`);
    }
    const now = new Date(this.clock()).toISOString();
    const alreadyResolved = alert.status === 'resolved';
    const updated: SuspectedAlert = {
      ...alert,
      status: 'resolved',
      resolvedAt: alreadyResolved ? alert.resolvedAt : now,
      updatedAt: alreadyResolved ? alert.updatedAt : now,
    };
    this.store.alerts.set(id, updated);
    const state = this.store.states.get(alert.sensorId);
    if (state && state.activeAlertId === id) {
      this.store.states.set(alert.sensorId, {
        ...state,
        activeAlertId: null,
        updatedAt: Timestamp.fromMillis(this.clock()),
      });
    }
    return updated;
  }
}
