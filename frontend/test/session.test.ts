import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../src/shared/api/client.ts';

test('a refused token ends the session; other errors and anonymous calls do not', async () => {
  let ended = 0;
  const answering = (status: number, token: string | null) =>
    createClient('', async () => new Response(JSON.stringify({ error: { code: 'X', message: 'x' } }), { status }),
      async () => token, () => void (ended += 1));
  await assert.rejects(answering(403, 't').me());
  await assert.rejects(answering(500, 't').me());
  await assert.rejects(answering(401, null).me());
  assert.equal(ended, 0);
  await assert.rejects(answering(401, 't').me());
  assert.equal(ended, 1);
});
