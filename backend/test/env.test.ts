import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Env } from '../src/config/env';

let validateEnv!: (raw: NodeJS.ProcessEnv) => Env;

before(() => {
  // Ensure importing env.ts does not evaluate as production.
  process.env.NODE_ENV = 'test';
  ({ validateEnv } = require('../src/config/env') as {
    validateEnv: (raw: NodeJS.ProcessEnv) => Env;
  });
});

test('development may run without Firebase credentials', () => {
  const env = validateEnv({ NODE_ENV: 'development' });
  assert.equal(env.NODE_ENV, 'development');
});

test('production requires Firebase credentials', () => {
  assert.throws(
    () => validateEnv({ NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example' }),
    /Firebase credentials/,
  );
});

test('production rejects wildcard CORS', () => {
  assert.throws(
    () =>
      validateEnv({
        NODE_ENV: 'production',
        CORS_ORIGINS: '*',
        GOOGLE_APPLICATION_CREDENTIALS: './key.json',
      }),
    /CORS_ORIGINS/,
  );
});

test('production requires explicit CORS origins', () => {
  assert.throws(
    () => validateEnv({ NODE_ENV: 'production', GOOGLE_APPLICATION_CREDENTIALS: './key.json' }),
    /CORS_ORIGINS/,
  );
});

test('production rejects a nonexistent credential file', () => {
  assert.throws(
    () =>
      validateEnv({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.example',
        GOOGLE_APPLICATION_CREDENTIALS: './definitely-missing-service-account.json',
      }),
    /GOOGLE_APPLICATION_CREDENTIALS/,
  );
});

test('production accepts explicit origins and credentials', () => {
  const env = validateEnv({
    NODE_ENV: 'production',
    CORS_ORIGINS: 'https://app.example, https://admin.example',
    FIREBASE_SERVICE_ACCOUNT: Buffer.from(JSON.stringify({ project_id: 'demo' })).toString(
      'base64',
    ),
  });
  assert.equal(env.NODE_ENV, 'production');
});
