import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignableRoles, canCreateSensor, canCreateZone, resolveRoute, ROUTES_FOR } from '../src/shared/lib/access.ts';

test('each role is offered only its own pages', () => {
  assert.equal(resolveRoute('CITIZEN', 'alerts'), null);
  assert.equal(resolveRoute('WORKER', 'users'), null);
  assert.equal(resolveRoute('REGION_OFFICER', 'users'), null);
  assert.equal(resolveRoute('ADMIN', 'audit'), null);
  assert.equal(resolveRoute('SUPER_ADMIN', 'audit'), 'audit');
  assert.equal(resolveRoute('CITIZEN', 'complaints'), null);
  assert.equal(resolveRoute('WORKER', 'complaints'), null);
  assert.equal(resolveRoute('CITIZEN', ''), 'home');
  assert.equal(resolveRoute('ADMIN', 'nonsense'), 'dashboard');
  assert.ok(!ROUTES_FOR.REGION_OFFICER.includes('simulator'));
});

test('nobody is offered Super Admin, and creation is limited', () => {
  for (const role of Object.keys(ROUTES_FOR) as (keyof typeof ROUTES_FOR)[]) {
    assert.ok(!assignableRoles(role).includes('SUPER_ADMIN'));
  }
  assert.ok(!assignableRoles('ADMIN').includes('ADMIN'));
  assert.deepEqual(assignableRoles('REGION_OFFICER'), []);
  assert.ok(canCreateSensor('ADMIN') && !canCreateZone('ADMIN'));
});
