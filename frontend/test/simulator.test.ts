import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../src/shared/api/client.ts';
import type { IngestResult, ReadingInput } from '../src/shared/api/types.ts';
import { createSimulator, isSimulated, settingsForZone, type Mode } from '../src/features/simulator/simulator.ts';

const ok = (duplicate = false) =>
  ({ data: { detection: { anomalous: false, streak: 0 } }, meta: { duplicate, eventCreated: false, alertCreated: false, alertSuppressedReason: null } }) as unknown as IngestResult;

function harness(reply: (input: ReadingInput, n: number) => Promise<IngestResult> = async () => ok(), random = () => 0.5) {
  const sent: ReadingInput[] = [];
  const timers = new Map<number, () => void>();
  let id = 0;
  const sim = createSimulator({
    send: (input) => reply(input, sent.push(input)),
    schedule: (task) => (timers.set((id += 1), task), id),
    cancel: (timer) => void timers.delete(timer as number),
    random,
  });
  sim.configure({}, 'DEV-1');
  return {
    sim,
    sent,
    timers,
    /** Fire the single pending timer and let the request settle. */
    async step() {
      assert.ok(timers.size <= 1, 'never more than one timer');
      const [entry] = timers;
      if (!entry) return;
      timers.delete(entry[0]);
      entry[1]();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

const fail = (status: number, code: string) => async () => {
  throw new ApiError(code, code, status);
};

test('each mode sends the expected values, with a new SIMULATED id each time', async () => {
  const h = harness();
  h.sim.start();
  const expected: [Mode, number, number][] = [['normal', 20, 3], ['high-flow', 60, 3], ['low-pressure', 20, 0.5], ['combined', 60, 0.5]];
  for (const [mode, flow, pressure] of expected) {
    h.sim.configure({ mode });
    await h.step();
    assert.deepEqual([h.sent.at(-1)?.flowRate, h.sent.at(-1)?.pressure], [flow, pressure]);
  }
  assert.equal(new Set(h.sent.map((r) => r.clientReadingId)).size, 4);
  assert.ok(h.sent.every((r) => isSimulated(r.clientReadingId) && /^[A-Za-z0-9._:-]{1,128}$/.test(r.clientReadingId)));
});

test('variation stays inside the configured percentage', async () => {
  const h = harness(undefined, () => 1);
  h.sim.start();
  await h.step();
  assert.equal(h.sent[0]?.flowRate, 20.6);
});

test('repeated start and resume never create a second loop', async () => {
  const h = harness();
  h.sim.start();
  h.sim.start();
  h.sim.resume();
  assert.equal(h.timers.size, 1);
  h.sim.pause();
  assert.equal(h.timers.size, 0);
  h.sim.resume();
  h.sim.resume();
  assert.equal(h.timers.size, 1);
  h.sim.stop();
  assert.equal(h.timers.size, 0);
});

test('a slow request is never overlapped, even after stop and start', async () => {
  let release!: (value: IngestResult) => void;
  const h = harness(() => new Promise((resolve) => (release = resolve)));
  h.sim.start();
  await h.step();
  h.sim.stop();
  h.sim.start();
  assert.equal(h.timers.size, 0);
  release(ok());
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.timers.size, 1);
  assert.equal(h.sent.length, 1);
});

test('an unanswered reading is retried unchanged, then the run pauses', async () => {
  const h = harness(fail(503, 'DATABASE_UNAVAILABLE'));
  h.sim.start();
  for (let i = 0; i < 3; i += 1) await h.step();
  assert.equal(h.sent.length, 3);
  assert.equal(new Set(h.sent).size, 1);
  assert.equal(h.sim.getSnapshot().status, 'paused');
  assert.equal(h.timers.size, 0);
});

test('a rate limit pauses at once and a server fault does too', async () => {
  for (const [status, code] of [[429, 'RATE_LIMITED'], [500, 'INTERNAL']] as const) {
    const h = harness(fail(status, code));
    h.sim.start();
    await h.step();
    assert.equal(h.sim.getSnapshot().status, 'paused');
    assert.equal(h.sim.getSnapshot().log[0]?.outcome, 'failed');
    assert.equal(h.sim.getSnapshot().stored, 0);
  }
});

test('a conflict is reported and the next reading is new', async () => {
  const h = harness(async (_input, n) => (n === 1 ? fail(409, 'CLIENT_READING_ID_CONFLICT')() : ok()));
  h.sim.start();
  await h.step();
  await h.step();
  assert.deepEqual(h.sim.getSnapshot().log.map((e) => e.outcome), ['stored', 'conflict']);
  assert.notEqual(h.sent[0]?.clientReadingId, h.sent[1]?.clientReadingId);
});

test('resending the last reading is shown as a duplicate and not counted', async () => {
  const h = harness(async (_input, n) => ok(n > 1));
  h.sim.start();
  await h.step();
  await h.sim.resendLast();
  assert.equal(h.sent[0], h.sent[1]);
  assert.equal(h.sim.getSnapshot().log[0]?.outcome, 'duplicate');
  assert.equal(h.sim.getSnapshot().stored, 1);
  assert.equal(h.timers.size, 1);
});

test('intermittent mode drops some readings', async () => {
  const values = [0.1, 0.9, 0.5, 0.5];
  const h = harness(undefined, () => values.shift() ?? 0.5);
  h.sim.configure({ mode: 'intermittent' });
  h.sim.start();
  await h.step();
  await h.step();
  assert.equal(h.sent.length, 1);
  assert.deepEqual(h.sim.getSnapshot().log.map((e) => e.outcome), ['stored', 'dropout']);
});

test('the run stops at its limit, and the interval cannot go below one second', async () => {
  const h = harness();
  h.sim.configure({ maxReadings: 2, intervalSeconds: 0 });
  assert.equal(h.sim.getSnapshot().settings.intervalSeconds, 1);
  h.sim.start();
  for (let i = 0; i < 5; i += 1) await h.step();
  assert.equal(h.sent.length, 2);
  assert.equal(h.sim.getSnapshot().status, 'stopped');
});

test('zone-based defaults are clearly abnormal when high or low', () => {
  assert.deepEqual(settingsForZone({ min: 10, max: 50 }, { min: 1, max: 4 }), {
    normalFlow: 22, highFlow: 60, normalPressure: 2.5, lowPressure: 0.6,
  });
});

test('a blockage scenario sends a rising tank with restricted downstream flow, and disconnected sends nothing', async () => {
  const h = harness();
  h.sim.configure({ mode: 'blockage' });
  h.sim.start();
  await h.step();
  await h.step();
  assert.deepEqual(h.sent.map((r) => r.tankLevelPct), [49, 53]);
  assert.ok(h.sent[0]!.downstreamFlowRate! < h.sent[0]!.flowRate * 0.6);
  h.sim.configure({ mode: 'disconnected' });
  await h.step();
  assert.equal(h.sent.length, 2);
  h.sim.configure({ mode: 'normal' });
  await h.step();
  assert.equal(h.sent[2]!.tankLevelPct, undefined, 'a plain pipe sensor reports no tank');
});
