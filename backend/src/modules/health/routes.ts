import { Router } from 'express';
import { checkFirestoreHealth, isFirebaseReady } from '../../lib/firebase';
import { env } from '../../config/env';

export const healthRouter = Router();

/** Lightweight liveness: process is up. Does not touch Firebase. */
healthRouter.get('/health', (_req, res) => {
  res.json({
    data: {
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      firebase: isFirebaseReady() ? 'ok' : 'degraded',
    },
  });
});

/**
 * Readiness: bounded Firestore connectivity probe.
 * Returns 503 with the standard envelope when unavailable. Never exposes
 * internal errors or credentials.
 */
healthRouter.get('/health/ready', async (_req, res) => {
  const result = await checkFirestoreHealth(env.READINESS_TIMEOUT_MS);
  if (!result.ok) {
    res.status(503).json({
      error: { code: 'SERVICE_UNAVAILABLE', message: 'Firestore is unavailable' },
    });
    return;
  }
  res.json({
    data: { status: 'ready', firebase: 'ok', timestamp: new Date().toISOString() },
  });
});
