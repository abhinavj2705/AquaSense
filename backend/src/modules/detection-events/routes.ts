import { Router } from 'express';
import { listDetectionEventsHandler } from './controller';
import {
  firestoreDetectionEventsService,
  type DetectionEventsService,
} from './service';

export function createDetectionEventsRouter(
  service: DetectionEventsService = firestoreDetectionEventsService,
): Router {
  const router = Router();
  router.get('/', listDetectionEventsHandler(service));
  return router;
}
