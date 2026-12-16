import { Router, type RequestHandler } from 'express';
import { principalOf, requireApproved, requirePermission } from '../auth/middleware';
import { assertZone } from '../auth/policy';
import { zoneOf, zoneOfDevice } from '../auth/users';
import { validateBody } from '../../middleware/validate';
import { writeLimiter } from '../../middleware/rateLimit';
import { ingestReadingSchema, type IngestReadingInput } from './schema';
import { ingestReadingHandler, listReadingsHandler } from './controller';
import { firestoreReadingsService, type ReadingsService } from './service';

/** A signed-in simulator user may only send readings for sensors in their region. */
const inRegion: RequestHandler = async (req, res, next) => {
  const principal = principalOf(res);
  if (principal.role !== 'SUPER_ADMIN') {
    const { sensorId, deviceId } = req.body as IngestReadingInput;
    assertZone(principal, sensorId ? await zoneOf('sensors', sensorId) : await zoneOfDevice(deviceId!));
  }
  next();
};

/**
 * Devices were authenticated by their key, so these checks apply to people only.
 * The handler's promise is returned so Express sees a refusal.
 */
const usersOnly =
  (check: RequestHandler): RequestHandler =>
  (req, res, next) =>
    res.locals['device'] ? next() : check(req, res, next);

/** POST /api/sensors/readings */
export function createSensorReadingsRouter(
  service: ReadingsService = firestoreReadingsService,
): Router {
  const router = Router();
  router.post(
    '/',
    writeLimiter,
    validateBody(ingestReadingSchema),
    usersOnly(requireApproved),
    usersOnly(requirePermission('simulateReadings')),
    usersOnly(inRegion),
    ingestReadingHandler(service),
  );
  return router;
}

/** GET /api/readings */
export function createReadingsRouter(service: ReadingsService = firestoreReadingsService): Router {
  const router = Router();
  router.get('/', requirePermission('viewOperations'), listReadingsHandler(service));
  return router;
}
