/**
 * Simulated sensor. It only calls the ingestion API, exactly as a device would;
 * detection, events and alerts are decided by the backend.
 */
import { ApiError } from '../../shared/api/client.ts';
import type { IngestResult, ReadingInput } from '../../shared/api/types.ts';

export const SIMULATED_PREFIX = 'sim-';
export const isSimulated = (clientReadingId: string | null): boolean =>
  clientReadingId?.startsWith(SIMULATED_PREFIX) ?? false;

export const MODES = {
  normal: 'Normal pipeline operation',
  'gradual-drop': 'Gradual pressure drop',
  'low-pressure': 'Sudden pressure drop',
  'high-flow': 'High flow',
  combined: 'High flow + low pressure',
  blockage: 'Blockage with water still coming in',
  'tank-rising': 'Tank level rising',
  overflow: 'Critical overflow risk',
  recovery: 'Recovery after an incident',
  disconnected: 'Sensor disconnected',
  intermittent: 'Intermittent readings',
} as const;
export type Mode = keyof typeof MODES;

export interface Settings {
  mode: Mode;
  normalFlow: number;
  highFlow: number;
  normalPressure: number;
  lowPressure: number;
  variationPct: number;
  intervalSeconds: number;
  /** The run stops by itself after this many ticks. */
  maxReadings: number;
  /** The chosen sensor has a configured tank, so normal readings report its level too. */
  hasTank?: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  mode: 'normal',
  normalFlow: 20,
  highFlow: 60,
  normalPressure: 3,
  lowPressure: 0.5,
  variationPct: 3,
  intervalSeconds: 5,
  maxReadings: 100,
};

/** Values that are clearly normal or abnormal for a zone's configured ranges. */
export function settingsForZone(
  flow: { min: number; max: number },
  pressure: { min: number; max: number },
): Pick<Settings, 'normalFlow' | 'highFlow' | 'normalPressure' | 'lowPressure'> {
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    normalFlow: round(flow.min + (flow.max - flow.min) * 0.3),
    highFlow: round(flow.max * 1.2),
    normalPressure: round((pressure.min + pressure.max) / 2),
    lowPressure: round(pressure.min * 0.6),
  };
}

export interface LogEntry {
  key: number;
  at: string;
  reading: ReadingInput | null;
  outcome: 'stored' | 'duplicate' | 'conflict' | 'failed' | 'dropout';
  message: string;
  anomalous?: boolean;
}

export interface Snapshot {
  status: 'stopped' | 'running' | 'paused';
  deviceId: string;
  settings: Settings;
  log: LogEntry[];
  stored: number;
  ticks: number;
  busy: boolean;
  notice: string | null;
}

interface Dependencies {
  send: (input: ReadingInput) => Promise<IngestResult>;
  schedule?: (task: () => void, ms: number) => unknown;
  cancel?: (timer: unknown) => void;
  random?: () => number;
}

const LOG_LIMIT = 30;
const MAX_FAILURES = 3;
/** The server may not have answered; sending the same reading again is safe. */
const RETRYABLE = new Set([0, 502, 503, 504]);

export function createSimulator({
  send,
  schedule = (task, ms) => setTimeout(task, ms),
  cancel = (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  random = Math.random,
}: Dependencies) {
  let state: Snapshot = {
    status: 'stopped',
    deviceId: '',
    settings: DEFAULT_SETTINGS,
    log: [],
    stored: 0,
    ticks: 0,
    busy: false,
    notice: null,
  };
  const listeners = new Set<() => void>();
  let timer: unknown = null;
  let run = 0;
  let failures = 0;
  let sequence = 0;
  let retry: ReadingInput | null = null;
  let lastStored: ReadingInput | null = null;
  /** Readings sent since the mode was chosen, so a scenario can develop over time. */
  let step = 0;

  const set = (patch: Partial<Snapshot>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };

  const clearTimer = () => {
    if (timer !== null) cancel(timer);
    timer = null;
  };

  /** At most one timer and one request exist at a time. */
  const plan = (ms: number) => {
    if (timer === null && !state.busy && state.status === 'running') timer = schedule(() => void tick(), ms);
  };

  const record = (entry: Omit<LogEntry, 'key' | 'at'>) =>
    set({ log: [{ key: (sequence += 1), at: new Date().toISOString(), ...entry }, ...state.log].slice(0, LOG_LIMIT) });

  const vary = (value: number) => {
    const factor = 1 + (random() * 2 - 1) * (state.settings.variationPct / 100);
    return Math.max(0, Math.round(value * factor * 100) / 100);
  };

  /** Tank level and downstream flow for this step, or nothing for a plain pipe sensor. */
  function tankValues(flow: number): Pick<ReadingInput, 'tankLevelPct' | 'downstreamFlowRate'> {
    const at = (level: number, share: number) => ({
      tankLevelPct: Math.min(99, Math.max(0, level)),
      downstreamFlowRate: Math.round(flow * share * 100) / 100,
    });
    switch (state.settings.mode) {
      case 'blockage': return at(Math.min(80, 45 + step * 4), 0.2);
      case 'tank-rising': return at(Math.min(80, 55 + step * 4), 0.95);
      case 'overflow': return at(82 + step * 3, 0.1);
      case 'recovery': return at(Math.max(35, 75 - step * 10), 1);
      default: return state.settings.hasTank ? at(35, 1) : {};
    }
  }

  function nextReading(): ReadingInput {
    const s = state.settings;
    step += 1;
    const high = s.mode === 'high-flow' || s.mode === 'combined';
    const low = s.mode === 'low-pressure' || s.mode === 'combined';
    const pressure =
      s.mode === 'gradual-drop'
        ? s.normalPressure - (s.normalPressure - s.lowPressure) * Math.min(1, step / 10)
        : low ? s.lowPressure : s.normalPressure;
    const flowRate = vary(high ? s.highFlow : s.normalFlow);
    return {
      deviceId: state.deviceId,
      flowRate,
      pressure: vary(pressure),
      ...tankValues(flowRate),
      recordedAt: new Date().toISOString(),
      clientReadingId: `${SIMULATED_PREFIX}${crypto.randomUUID()}`,
    };
  }

  /** Send one payload and report exactly what the backend said. */
  async function transmit(reading: ReadingInput, owner: number): Promise<void> {
    set({ busy: true });
    try {
      const { data, meta } = await send(reading);
      const detection = data.detection;
      const parts = meta.duplicate
        ? ['Already stored; nothing new written']
        : [detection?.anomalous ? `Abnormal (${detection.streak} in a row)` : 'Normal'];
      if (meta.eventCreated) parts.push('detection event recorded');
      if (meta.alertCreated) parts.push(detection?.anomalous ? 'alert raised' : 'blockage or tank alert raised');
      if (!meta.duplicate && meta.alertSuppressedReason) {
        parts.push(`no new alert: ${meta.alertSuppressedReason.replaceAll('_', ' ')}`);
      }
      record({ reading, outcome: meta.duplicate ? 'duplicate' : 'stored', message: parts.join(' · '), anomalous: detection?.anomalous });
      if (owner !== run) return;
      lastStored = reading;
      failures = 0;
      if (retry === reading) retry = null;
      if (!meta.duplicate) set({ stored: state.stored + 1 });
    } catch (err) {
      const error = err instanceof ApiError ? err : new ApiError('UNKNOWN', String(err), 0);
      const conflict = error.status === 409;
      record({ reading, outcome: conflict ? 'conflict' : 'failed', message: `${error.code}: ${error.message}` });
      if (owner !== run) return;
      if (conflict || error.status === 400) {
        retry = null;
        if (error.status === 400) pause(`The backend rejected the reading: ${error.message}`);
        return;
      }
      retry = reading;
      if (error.status === 429) {
        pause('Rate limit reached. Raise WRITE_RATE_LIMIT_MAX and RATE_LIMIT_MAX in backend/.env, restart the backend, then resume.');
      } else if (!RETRYABLE.has(error.status)) {
        pause(`Paused: ${error.message} (${error.code})`);
      } else if ((failures += 1) >= MAX_FAILURES) {
        pause(`Paused after ${MAX_FAILURES} failed attempts. The same reading is retried when you resume.`);
      }
    } finally {
      set({ busy: false });
    }
  }

  async function tick(): Promise<void> {
    timer = null;
    if (state.status !== 'running' || state.busy) return;
    const owner = run;
    if (!retry) {
      if (state.ticks >= state.settings.maxReadings) {
        set({ status: 'stopped', notice: `Finished: reached ${state.settings.maxReadings} readings.` });
        return;
      }
      set({ ticks: state.ticks + 1 });
    }
    if (!retry && state.settings.mode === 'disconnected') {
      record({ reading: null, outcome: 'dropout', message: 'Sensor disconnected: nothing sent' });
    } else if (!retry && state.settings.mode === 'intermittent' && random() < 0.5) {
      record({ reading: null, outcome: 'dropout', message: 'Simulated dropout: nothing sent' });
    } else {
      await transmit(retry ?? nextReading(), owner);
    }
    plan(state.settings.intervalSeconds * 1000);
  }

  function pause(notice: string | null = null): void {
    if (state.status !== 'running') return;
    clearTimer();
    set({ status: 'paused', notice });
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => state,
    /** Changes apply to the next reading. The sensor can only change while stopped. */
    configure(patch: Partial<Settings>, deviceId?: string) {
      const settings = { ...state.settings, ...patch };
      settings.intervalSeconds = Math.max(1, settings.intervalSeconds);
      if (patch.mode && patch.mode !== state.settings.mode) step = 0;
      set({ settings, ...(deviceId !== undefined && state.status === 'stopped' ? { deviceId } : {}) });
    },
    start() {
      if (state.status !== 'stopped' || !state.deviceId) return;
      run += 1;
      failures = 0;
      retry = null;
      lastStored = null;
      step = 0;
      set({ status: 'running', log: [], stored: 0, ticks: 0, notice: null });
      plan(0);
    },
    pause: () => pause(),
    resume() {
      if (state.status !== 'paused') return;
      failures = 0;
      set({ status: 'running', notice: null });
      plan(0);
    },
    stop() {
      run += 1;
      clearTimer();
      retry = null;
      set({ status: 'stopped', notice: null });
    },
    /** Send the last stored reading again, to show that retries do not duplicate. */
    async resendLast() {
      if (!lastStored || state.busy) return;
      clearTimer();
      await transmit(lastStored, run);
      plan(state.settings.intervalSeconds * 1000);
    },
  };
}
