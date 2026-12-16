import express from 'express';
import helmet from 'helmet';
import cors, { type CorsOptions } from 'cors';
import { env, parseTrustProxy } from './config/env';
import { parseOrigins } from './utils/origins';
import { healthRouter } from './modules/health/routes';
import { zonesRouter } from './modules/zones/routes';
import { sensorsRouter } from './modules/sensors/routes';
import { apiLimiter } from './middleware/rateLimit';
import { notFound } from './middleware/notFound';
import { errorHandler } from './middleware/errorHandler';

function buildCorsOrigin(raw: string | undefined): CorsOptions['origin'] {
  const origins = parseOrigins(raw);
  // Empty allowlist disables cross-origin access (no silent wildcard).
  if (origins.length === 0) {
    return false;
  }
  if (origins.includes('*')) {
    return '*';
  }
  return origins;
}

/**
 * Build the Express application. Kept separate from the server bootstrap so
 * tests can mount it without binding a fixed port or requiring credentials.
 */
export function createApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  // Explicit, environment-controlled proxy trust. Defaults to false.
  app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));

  app.use(helmet());
  app.use(cors({ origin: buildCorsOrigin(env.CORS_ORIGINS) }));
  app.use(express.json({ limit: '100kb' }));

  // Health/readiness are mounted before the API limiter so platform probes do
  // not consume the client request budget (and are never rate-limited).
  app.use('/api', healthRouter);

  app.use('/api/zones', apiLimiter, zonesRouter);
  app.use('/api/sensors', apiLimiter, sensorsRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
