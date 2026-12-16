import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseMode } from './mode.mjs';

test('demo only when no credential is configured, or when asked for', () => {
  assert.deepEqual(chooseMode({}), { demo: true, reason: 'no Firebase credentials are configured', port: 3000 });
  assert.equal(chooseMode({ dotenv: { GOOGLE_APPLICATION_CREDENTIALS: './missing.json', PORT: '4000' } }).demo, false);
  assert.equal(chooseMode({ env: { FIREBASE_SERVICE_ACCOUNT: 'x' } }).demo, false);
  assert.equal(chooseMode({ forceDemo: true, env: { FIREBASE_SERVICE_ACCOUNT: 'x', PORT: '4000' } }).port, 3000);
  assert.equal(chooseMode({ dotenv: { FIREBASE_SERVICE_ACCOUNT: '', FIREBASE_PROJECT_ID: 'p' } }).demo, true);
});

test('production is refused, even with --demo', () => {
  assert.throws(() => chooseMode({ forceDemo: true, dotenv: { NODE_ENV: 'production' } }));
});
