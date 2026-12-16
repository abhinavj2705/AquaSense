import { Router } from 'express';
import { requirePermission } from '../auth/middleware';
import { writeLimiter } from '../../middleware/rateLimit';
import {
  acknowledgeAlertHandler,
  listAlertsHandler,
  resolveAlertHandler,
} from './controller';
import { firestoreAlertsService, type AlertsService } from './service';

export function createAlertsRouter(service: AlertsService = firestoreAlertsService): Router {
  const router = Router();
  router.get('/', requirePermission('viewOperations'), listAlertsHandler(service));
  router.patch('/:id/acknowledge', writeLimiter, requirePermission('handleAlerts'), acknowledgeAlertHandler(service));
  router.patch('/:id/resolve', writeLimiter, requirePermission('handleAlerts'), resolveAlertHandler(service));
  return router;
}
