/**
 * Calculations over stored readings. Nothing here detects leaks or fills gaps:
 * abnormal flags and baselines are the backend's, and the excess volume is an
 * estimate.
 */
import type { Page, Reading } from '../../shared/api/types.ts';

export const PERIODS = {
  '15m': ['Last 15 minutes', 15 * 60_000],
  '1h': ['Last hour', 3_600_000],
  '24h': ['Last 24 hours', 86_400_000],
  '7d': ['Last 7 days', 7 * 86_400_000],
  all: ['All available', Infinity],
  custom: ['Custom range', 0],
} as const;
export type Period = keyof typeof PERIODS;

export type Window = { from: number; to: number } | { error: string };

export function resolvePeriod(period: Period, fromText: string, toText: string, now = Date.now()): Window {
  if (period !== 'custom') return { from: now - PERIODS[period][1], to: Infinity };
  if (!fromText && !toText) return { error: 'Choose a start time, an end time, or both.' };
  const from = fromText ? Date.parse(fromText) : -Infinity;
  const to = toText ? Date.parse(toText) : Infinity;
  if (Number.isNaN(from) || Number.isNaN(to)) return { error: 'Enter valid dates.' };
  if (from >= to) return { error: 'The start time must be before the end time.' };
  if (from > now) return { error: 'The start time is in the future.' };
  return { from, to };
}

export interface History<T> {
  items: T[];
  /** False when the page cap stopped loading before the start of the window. */
  complete: boolean;
  /** Time of the oldest record fetched, in or out of the window. */
  oldest: number | null;
}

export const MAX_PAGES = 10;

/**
 * The API has no date filter and returns newest first, so page back until the
 * window's start is passed.
 */
export async function loadHistory<T>(
  fetchPage: (cursor: string | undefined) => Promise<Page<T>>,
  timeOf: (item: T) => string | null,
  { from, to }: { from: number; to: number },
  maxPages = MAX_PAGES,
): Promise<History<T>> {
  const items: T[] = [];
  let cursor: string | undefined;
  let oldest: number | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const { data, meta } = await fetchPage(cursor);
    for (const item of data) {
      const time = Date.parse(timeOf(item) ?? '');
      if (Number.isNaN(time)) continue;
      oldest = oldest === null ? time : Math.min(oldest, time);
      if (time >= from && time <= to) items.push(item);
    }
    if (!meta.nextCursor || (oldest !== null && oldest < from)) return { items, complete: true, oldest };
    cursor = meta.nextCursor;
  }
  return { items, complete: false, oldest };
}

const at = (reading: Reading) => Date.parse(reading.ingestedAt ?? '');

export interface Excess {
  /** Estimated litres above the reference flow. */
  litres: number;
  /** Minutes of flagged high flow that the estimate covers. */
  minutes: number;
  flagged: number;
  /** Flagged readings with no baseline, measured against the limit instead. */
  usedLimit: number;
}

/**
 * For one sensor: sum (measured flow - reference flow) x time until the next
 * reading, over readings the backend flagged HIGH_FLOW. Time per reading is
 * capped at `maxGapMs`; the last reading covers no time.
 */
export function estimateExcess(readings: Reading[], maxGapMs: number): Excess {
  const series = [...readings].sort((a, b) => at(a) - at(b));
  const result: Excess = { litres: 0, minutes: 0, flagged: 0, usedLimit: 0 };
  series.forEach((reading, i) => {
    const detection = reading.detection;
    if (!detection?.reasons.includes('HIGH_FLOW')) return;
    result.flagged += 1;
    const next = series[i + 1];
    if (!next) return;
    const reference = detection.baseline.flow ?? detection.thresholds.flowHigh;
    if (detection.baseline.flow === null) result.usedLimit += 1;
    const minutes = Math.min(at(next) - at(reading), maxGapMs) / 60_000;
    result.litres += Math.max(0, reading.flowRate - reference) * minutes;
    result.minutes += minutes;
  });
  return result;
}

export interface Bucket {
  start: number;
  normal: number;
  abnormal: number;
}

/** Stored readings counted into equal time slots. Empty slots mean nothing arrived. */
export function bucketCounts(readings: Reading[], slots = 24): { size: number; buckets: Bucket[] } {
  if (readings.length === 0) return { size: 0, buckets: [] };
  const times = readings.map(at);
  const first = Math.min(...times);
  const span = Math.max(...times) - first;
  const size = Math.max(1000, Math.ceil((span + 1) / slots / 1000) * 1000);
  const buckets = Array.from({ length: Math.floor(span / size) + 1 }, (_, i) => ({
    start: first + i * size,
    normal: 0,
    abnormal: 0,
  }));
  readings.forEach((reading, i) => {
    buckets[Math.floor((times[i]! - first) / size)]![reading.detection?.anomalous ? 'abnormal' : 'normal'] += 1;
  });
  return { size, buckets };
}

export interface ZoneRow {
  id: string;
  name: string;
  sensors: number;
  readings: number;
  abnormal: number;
  lastAt: number;
}

export function summariseZones(readings: Reading[]): ZoneRow[] {
  const zones = new Map<string, ZoneRow & { ids: Set<string> }>();
  for (const r of readings) {
    const zone = zones.get(r.zoneId) ?? {
      id: r.zoneId, name: r.zoneName, sensors: 0, readings: 0, abnormal: 0, lastAt: 0, ids: new Set<string>(),
    };
    zone.ids.add(r.sensorId);
    zone.sensors = zone.ids.size;
    zone.readings += 1;
    zone.abnormal += r.detection?.anomalous ? 1 : 0;
    zone.lastAt = Math.max(zone.lastAt, at(r));
    zones.set(r.zoneId, zone);
  }
  return [...zones.values()].sort((a, b) => b.abnormal - a.abnormal || a.name.localeCompare(b.name));
}
