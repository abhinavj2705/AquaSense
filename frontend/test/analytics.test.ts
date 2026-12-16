import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Page, Reading } from '../src/shared/api/types.ts';
import { bucketCounts, estimateExcess, loadHistory, resolvePeriod, summariseZones } from '../src/features/analytics/analytics.ts';

const T = Date.parse('2026-12-16T12:00:00Z');
function reading(second: number, flowRate = 20, high = false, baseline: number | null = 20, sensorId = 's1'): Reading {
  return {
    id: `${sensorId}-${second}`, sensorId, zoneId: 'z1', zoneName: 'North', flowRate,
    ingestedAt: new Date(T + second * 1000).toISOString(),
    detection: { anomalous: high, reasons: high ? ['HIGH_FLOW'] : [], baseline: { flow: baseline }, thresholds: { flowHigh: 25 } },
  } as unknown as Reading;
}

test('excess is flow above the baseline times the time to the next reading', () => {
  // 30 L/min extra for 30 s, then 40 extra across a silence capped at 60 s.
  const result = estimateExcess([reading(630, 20), reading(0, 50, true), reading(30, 60, true)], 60_000);
  assert.deepEqual(result, { litres: 55, minutes: 1.5, flagged: 2, usedLimit: 0 });
});

test('no baseline falls back to the limit; the last reading and normal flow add nothing', () => {
  const result = estimateExcess([reading(0, 55, true, null), reading(60, 90, false), reading(120, 55, true)], 60_000);
  assert.deepEqual(result, { litres: 30, minutes: 1, flagged: 2, usedLimit: 1 });
});

test('history pages back until the window start, then stops', async () => {
  const pages: Page<Reading>[] = [
    { data: [reading(300), reading(200)], meta: { nextCursor: 'a' } },
    { data: [reading(100), reading(0)], meta: { nextCursor: 'b' } },
  ];
  const cursors: (string | undefined)[] = [];
  const fetchPage = async (cursor?: string) => {
    cursors.push(cursor);
    return pages[cursors.length - 1]!;
  };
  const history = await loadHistory(fetchPage, (r) => r.ingestedAt, { from: T + 50_000, to: T + 250_000 });
  assert.deepEqual(history.items.map((r) => r.id), ['s1-200', 's1-100']);
  assert.equal(history.complete, true);
  assert.deepEqual(cursors, [undefined, 'a']);
});

test('the page cap is reported as incomplete', async () => {
  let calls = 0;
  const history = await loadHistory(
    async () => ({ data: [reading(-(calls += 1))], meta: { nextCursor: 'more' } }),
    (r) => r.ingestedAt,
    { from: -Infinity, to: Infinity },
    3,
  );
  assert.deepEqual([calls, history.complete, history.oldest], [3, false, T - 3000]);
});

test('invalid time filters are explained', () => {
  const error = (from: string, to: string) => resolvePeriod('custom', from, to, T);
  assert.ok('error' in error('', ''));
  assert.ok('error' in error('2026-12-16T11:00Z', '2026-12-16T10:00Z'));
  assert.ok('error' in error('2027-01-01T00:00Z', ''));
  assert.ok('error' in error('nonsense', ''));
  assert.deepEqual(resolvePeriod('1h', '', '', T), { from: T - 3_600_000, to: Infinity });
});

test('counts keep empty slots and split abnormal readings', () => {
  const { size, buckets } = bucketCounts([reading(0), reading(1), reading(47, 60, true)], 24);
  assert.equal(size, 2000);
  assert.equal(buckets.length, 24);
  assert.deepEqual([buckets[0]?.normal, buckets[1]?.normal, buckets[23]?.abnormal], [2, 0, 1]);
  assert.deepEqual(bucketCounts([]), { size: 0, buckets: [] });
});

test('zones count distinct sensors and abnormal readings', () => {
  const [zone] = summariseZones([reading(0), reading(1, 60, true), reading(2, 20, false, 20, 's2')]);
  assert.deepEqual([zone?.sensors, zone?.readings, zone?.abnormal, zone?.lastAt], [2, 3, 1, T + 2000]);
});
