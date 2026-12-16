import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../src/shared/api/client.ts';
import type { Alert } from '../src/shared/api/types.ts';
import { createAlertActions, shortId } from '../src/features/alerts/alertActions.ts';

const reply = (status: Alert['status']) => ({ data: { status } as Alert });

test('a pending alert ignores further clicks, other alerts do not', async () => {
  const calls: string[] = [];
  const release: (() => void)[] = [];
  const send = (verb: string, status: Alert['status']) => (id: string) => {
    calls.push(`${verb} ${id}`);
    return new Promise<{ data: Alert }>((resolve) => release.push(() => resolve(reply(status))));
  };
  const actions = createAlertActions({ acknowledge: send('ack', 'acknowledged'), resolve: send('res', 'resolved') });

  const first = actions.run('acknowledge', 'a');
  void actions.run('acknowledge', 'a');
  void actions.run('resolve', 'a');
  const second = actions.run('resolve', 'b');
  assert.deepEqual(calls, ['ack a', 'res b']);
  assert.deepEqual(actions.getSnapshot().pending, { a: 'acknowledge', b: 'resolve' });
  release.forEach((done) => done());
  await Promise.all([first, second]);
  assert.deepEqual(actions.getSnapshot().pending, {});
  assert.equal(actions.getSnapshot().version, 2);
});

test('success reports the status the backend returned', async () => {
  const actions = createAlertActions({ acknowledge: async () => reply('acknowledged'), resolve: async () => reply('resolved') });
  await actions.run('resolve', 'a');
  assert.deepEqual(actions.getSnapshot().notice, { ok: true, text: 'Alert a is resolved.' });
});

test('a rejected transition is shown, unlocks the alert and triggers a reload', async () => {
  const actions = createAlertActions({
    acknowledge: async () => {
      throw new ApiError('ALERT_NOT_ACTIVE', 'A resolved alert cannot be acknowledged', 409);
    },
    resolve: async () => reply('resolved'),
  });
  await actions.run('acknowledge', 'a');
  assert.deepEqual(actions.getSnapshot(), {
    pending: {},
    notice: { ok: false, text: 'Not allowed: A resolved alert cannot be acknowledged (ALERT_NOT_ACTIVE)' },
    version: 1,
  });
});

test('long ids keep their distinguishing end', () => {
  assert.equal(shortId('abcdefghij-12345678'), '…12345678');
});
