import { config as loadDotenv } from 'dotenv';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { parseOrigins } from '../utils/origins';

// Tests must never pick up real credentials from .env and write to a live database.
if (!process.env['NODE_TEST_CONTEXT']) loadDotenv({ quiet: true });

/**
 * Environment configuration.
 *
 * Server settings have safe defaults so the app (and tests) can boot without a
 * .env file. Firebase credentials are optional in development but required in
 * production (validated below, before the server starts).
 *
 * Security posture:
 * - CORS has NO default allowlist; unset means cross-origin is denied.
 * - `*` and empty allowlists are rejected in production.
 * - Production requires Firebase credentials.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(3000),
  // Loopback by default. Set 0.0.0.0 only on a network you trust (for example,
  // to let an ESP32 reach it).
  HOST: z.string().min(1).default('127.0.0.1'),
  // The one Google address that becomes the first Super Admin. Server-side only.
  SUPER_ADMIN_BOOTSTRAP_EMAIL: z.email().optional(),
  // Sent by devices as X-Device-Key to post readings. Unset: no device can post.
  DEVICE_API_KEY: z.string().min(24, 'must be at least 24 characters').optional(),
  // Cloudflare R2 (private bucket). Backend only. All unset: uploads are off.
  R2_ACCOUNT_ID: z.string().min(1).optional(),
  R2_ENDPOINT: z.url().optional(),
  R2_BUCKET: z.string().min(1).optional(),
  R2_ACCESS_KEY_ID: z.string().min(1).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  // No default: absence means "deny cross-origin", never wildcard.
  CORS_ORIGINS: z.string().optional(),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  // Pages refresh every minute: one open dashboard is about 250 reads per window.
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(1500),
  WRITE_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  // Safe default: do not trust proxy headers. Set explicitly for your platform.
  TRUST_PROXY: z.string().default('false'),
  READINESS_TIMEOUT_MS: z.coerce.number().int().positive().default(3000),
  // Suppress a new suspected-leak alert for this long after the last alert.
  ALERT_COOLDOWN_MS: z.coerce.number().int().nonnegative().default(10 * 60 * 1000),

  // Normal readings older than this are never used as baseline samples.
  // 1 hour to 30 days, in plain digits. Out-of-range values stop startup.
  BASELINE_MAX_AGE_MS: z
    .string()
    .regex(/^[0-9]+$/, 'must be a whole number of milliseconds')
    .transform(Number)
    .pipe(
      z
        .number()
        .min(60 * 60 * 1000, 'must be at least 3600000 (1 hour)')
        .max(30 * 24 * 60 * 60 * 1000, 'must be at most 2592000000 (30 days)'),
    )
    .default(7 * 24 * 60 * 60 * 1000),

  // Firebase Admin credentials — exactly one source is required in production.
  FIREBASE_PROJECT_ID: z.string().min(1).optional(),
  GOOGLE_APPLICATION_CREDENTIALS: z.string().min(1).optional(),
  FIREBASE_SERVICE_ACCOUNT: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EnvValidationError';
  }
}

export type TrustProxySetting = boolean | number | string;

/** Parse TRUST_PROXY into a value Express accepts. Default is `false` (safe). */
export function parseTrustProxy(raw: string): TrustProxySetting {
  const value = raw.trim();
  if (value === '' || value.toLowerCase() === 'false') {
    return false;
  }
  if (value.toLowerCase() === 'true') {
    return true;
  }
  if (/^\d+$/.test(value)) {
    return Number(value);
  }
  return value;
}

export function validateEnv(raw: NodeJS.ProcessEnv): Env {
  // .env.example leaves these blank, and a blank one means "not set". Settings
  // with a default are still checked, so an emptied limit stops startup.
  const blankIsUnset = /^(SUPER_ADMIN_BOOTSTRAP_EMAIL|DEVICE_API_KEY|R2_|FIREBASE_|GOOGLE_)/;
  const set = Object.fromEntries(
    Object.entries(raw).filter(([name, value]) => value !== '' || !blankIsUnset.test(name)),
  );
  const parsed = envSchema.safeParse(set);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => ` - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new EnvValidationError(`Invalid environment configuration:\n${details}`);
  }

  const data = parsed.data;

  if (data.NODE_ENV === 'production') {
    const origins = parseOrigins(data.CORS_ORIGINS);
    if (origins.length === 0) {
      throw new EnvValidationError(
        'Production requires CORS_ORIGINS to list at least one explicit allowed origin.',
      );
    }
    if (origins.includes('*')) {
      throw new EnvValidationError('CORS_ORIGINS must not contain "*" in production.');
    }
    if (!data.FIREBASE_SERVICE_ACCOUNT && !data.GOOGLE_APPLICATION_CREDENTIALS) {
      throw new EnvValidationError(
        'Production requires Firebase credentials (FIREBASE_SERVICE_ACCOUNT or GOOGLE_APPLICATION_CREDENTIALS).',
      );
    }
    // Validate the credential *path* before startup; the file is parsed and
    // validated eagerly during Firebase initialisation as well. The path is
    // not sensitive, but it is also never echoed here.
    if (
      !data.FIREBASE_SERVICE_ACCOUNT &&
      data.GOOGLE_APPLICATION_CREDENTIALS &&
      !existsSync(data.GOOGLE_APPLICATION_CREDENTIALS)
    ) {
      throw new EnvValidationError(
        'GOOGLE_APPLICATION_CREDENTIALS must point to an existing service account file.',
      );
    }
  }

  return data;
}

function loadEnv(): Env {
  try {
    return validateEnv(process.env);
  } catch (err) {
    // Print only the validation summary; never print env values/credentials.
    console.error(err instanceof Error ? err.message : 'Invalid environment configuration.');
    process.exit(1);
  }
}

export const env = loadEnv();
