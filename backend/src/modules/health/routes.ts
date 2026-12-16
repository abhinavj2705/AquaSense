import { Router } from 'express';
import { isFirebaseReady } from '../../lib/firebase';

export const healthRouter = Router();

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
