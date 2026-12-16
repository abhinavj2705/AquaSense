import express from 'express';
import helmet from 'helmet';
import cors, { type CorsOptions } from 'cors';
import { env, parseTrustProxy } from './config/env';
import { parseOrigins } from './utils/origins';
import { healthRouter } from './modules/health/routes';
import { zonesRouter } from './modules/zones/routes';
import { sensorsRouter } from './modules/sensors/routes';
import { createSensorReadingsRouter, createReadingsRouter } from './modules/readings/routes';
import type { ReadingsService } from './modules/readings/service';
import { createDetectionEventsRouter } from './modules/detection-events/routes';
import type { DetectionEventsService } from './modules/detection-events/service';
import { createAlertsRouter } from './modules/alerts/routes';
import type { AlertsService } from './modules/alerts/service';
import { createAuthenticate, deviceOrUser, requireApproved } from './modules/auth/middleware';
import { createAuthRouter } from './modules/auth/routes';
import { storeFromEnv, type FileStore } from './lib/fileStore';
import { createFilesRouter } from './modules/files/routes';
import { createComplaintsRouter } from './modules/complaints/routes';
import { createMapRouter } from './modules/map/routes';
import { verifyFirebaseToken, type VerifyToken } from './modules/auth/verify';
import { apiLimiter } from './middleware/rateLimit';
import { notFound } from './middleware/notFound';
import { errorHandler } from './middleware/errorHandler';

export interface AppServices {
  readings?: ReadingsService;
  detectionEvents?: DetectionEventsService;
  alerts?: AlertsService;
  /** Attachment storage. Defaults to R2 when configured, otherwise none. */
  files?: FileStore | null;
  /** How sign-in tokens are checked. Defaults to Firebase. */
  verifyToken?: VerifyToken;
  /** Replaces authentication altogether. For tests of other behaviour only. */
  authenticate?: express.RequestHandler;
}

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
export function createApp(services: AppServices = {}): express.Express {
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

  const authenticate =
    services.authenticate ?? createAuthenticate(services.verifyToken ?? verifyFirebaseToken);
  const signedIn = [apiLimiter, authenticate, requireApproved];
  app.use('/api', createAuthRouter(authenticate));
  app.use('/api', createMapRouter(authenticate));

  app.use('/api', createComplaintsRouter(authenticate));
  app.use(
    '/api',
    createFilesRouter(authenticate, services.files === undefined ? storeFromEnv() : services.files),
  );

  // More specific sensor route must be mounted before /api/sensors.
  app.use(
    '/api/sensors/readings',
    apiLimiter,
    deviceOrUser(authenticate),
    createSensorReadingsRouter(services.readings),
  );
  app.use('/api/readings', ...signedIn, createReadingsRouter(services.readings));
  app.use(
    '/api/detection-events',
    ...signedIn,
    createDetectionEventsRouter(services.detectionEvents),
  );
  app.use('/api/alerts', ...signedIn, createAlertsRouter(services.alerts));

  app.use('/api/zones', ...signedIn, zonesRouter);
  app.use('/api/sensors', ...signedIn, sensorsRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
