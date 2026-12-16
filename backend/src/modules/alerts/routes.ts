import { Router } from 'express';
import { writeLimiter } from '../../middleware/rateLimit';
import {
  acknowledgeAlertHandler,
  listAlertsHandler,
  resolveAlertHandler,
} from './controller';
import { firestoreAlertsService, type AlertsService } from './service';

export function createAlertsRouter(service: AlertsService = firestoreAlertsService): Router {
  const router = Router();
  router.get('/', listAlertsHandler(service));
  router.patch('/:id/acknowledge', writeLimiter, acknowledgeAlertHandler(service));
  router.patch('/:id/resolve', writeLimiter, resolveAlertHandler(service));
  return router;
}
