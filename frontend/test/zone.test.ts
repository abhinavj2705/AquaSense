import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountsIn, inZone } from '../src/shared/lib/zone.ts';

test('a zone filter keeps only that zone, and no filter keeps everything', () => {
  const users = [{ zoneIds: ['a'] }, { zoneIds: ['a', 'b'] }, { zoneIds: [] }];
  assert.equal(accountsIn('', users).length, 3);
  assert.equal(accountsIn('b', users).length, 1);
  assert.equal(accountsIn('c', users).length, 0);
  assert.ok(inZone('', { zoneId: 'a' }) && inZone('a', { zoneId: 'a' }) && !inZone('b', { zoneId: 'a' }));
});
