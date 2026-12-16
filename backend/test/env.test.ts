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

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const maxAge = (value: string) => validateEnv({ BASELINE_MAX_AGE_MS: value }).BASELINE_MAX_AGE_MS;

test('BASELINE_MAX_AGE_MS defaults to 7 days', () => {
  assert.equal(validateEnv({}).BASELINE_MAX_AGE_MS, 7 * DAY_MS);
});

test('BASELINE_MAX_AGE_MS accepts its minimum and maximum', () => {
  assert.equal(maxAge(String(HOUR_MS)), HOUR_MS);
  assert.equal(maxAge(String(30 * DAY_MS)), 30 * DAY_MS);
});

for (const [reason, values] of [
  ['below the minimum', [String(HOUR_MS - 1), '7']],
  ['above the maximum', [String(30 * DAY_MS + 1), '100000000000000']],
  ['decimals', ['3600000.5', '3600000.0']],
  ['empty or malformed values', ['', ' ', 'abc', '7d', '3.6e6', '0x36EE80', ' 3600000 ']],
  ['zero and negative values', ['0', '-1', '-3600000']],
] as const) {
  test(`BASELINE_MAX_AGE_MS rejects ${reason}`, () => {
    for (const value of values) {
      assert.throws(() => maxAge(value), /BASELINE_MAX_AGE_MS/, JSON.stringify(value));
    }
  });
}

test('a copied .env.example starts the server, and allows an open dashboard', () => {
  const { readFileSync } = require('node:fs') as typeof import('node:fs');
  const { parse } = require('dotenv') as typeof import('dotenv');
  const config = validateEnv(parse(readFileSync('.env.example')));
  assert.equal(config.DEVICE_API_KEY, undefined);
  assert.equal(config.SUPER_ADMIN_BOOTSTRAP_EMAIL, undefined);
  assert.ok(config.RATE_LIMIT_MAX >= 1000);
});

test('tests do not read credentials from backend/.env', () => {
  require('../src/config/env');
  assert.equal(process.env['GOOGLE_APPLICATION_CREDENTIALS'], undefined);
  assert.equal(process.env['SUPER_ADMIN_BOOTSTRAP_EMAIL'], undefined);
});
