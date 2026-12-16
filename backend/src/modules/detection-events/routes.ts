import { Router } from 'express';
import { requirePermission } from '../auth/middleware';
import { listDetectionEventsHandler } from './controller';
import {
  firestoreDetectionEventsService,
  type DetectionEventsService,
} from './service';

export function createDetectionEventsRouter(
  service: DetectionEventsService = firestoreDetectionEventsService,
): Router {
  const router = Router();
  router.get('/', requirePermission('viewOperations'), listDetectionEventsHandler(service));
  return router;
}
