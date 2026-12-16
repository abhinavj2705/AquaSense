import express from 'express';
import helmet from 'helmet';
import cors, { type CorsOptions } from 'cors';
import { rateLimit } from 'express-rate-limit';
import { env } from './config/env';
import { healthRouter } from './modules/health/routes';
import { zonesRouter } from './modules/zones/routes';
import { sensorsRouter } from './modules/sensors/routes';
import { notFound } from './middleware/notFound';
import { errorHandler } from './middleware/errorHandler';

function buildCorsOrigin(raw: string): CorsOptions['origin'] {
  const trimmed = raw.trim();
  if (trimmed === '*') {
    return '*';
  }
  return trimmed
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

/**
 * Build the Express application. Kept separate from the server bootstrap so
 * tests can mount it without binding a fixed port or requiring credentials.
 */
export function createApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: buildCorsOrigin(env.CORS_ORIGINS) }));
  app.use(
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      limit: env.RATE_LIMIT_MAX,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', healthRouter);
  app.use('/api/zones', zonesRouter);
  app.use('/api/sensors', sensorsRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
