import { Router } from 'express';
import { validateBody } from '../../middleware/validate';
import { writeLimiter } from '../../middleware/rateLimit';
import { ingestReadingSchema } from './schema';
import { ingestReadingHandler, listReadingsHandler } from './controller';
import { firestoreReadingsService, type ReadingsService } from './service';

/** POST /api/sensors/readings */
export function createSensorReadingsRouter(
  service: ReadingsService = firestoreReadingsService,
): Router {
  const router = Router();
  router.post('/', writeLimiter, validateBody(ingestReadingSchema), ingestReadingHandler(service));
  return router;
}

/** GET /api/readings */
export function createReadingsRouter(service: ReadingsService = firestoreReadingsService): Router {
  const router = Router();
  router.get('/', listReadingsHandler(service));
  return router;
}
