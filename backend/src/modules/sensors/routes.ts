import { Router } from 'express';
import { requirePermission } from '../auth/middleware';
import { validateBody } from '../../middleware/validate';
import { writeLimiter } from '../../middleware/rateLimit';
import { createSensorHandler, listSensorsHandler } from './controller';
import { createSensorSchema } from './schema';

export const sensorsRouter = Router();

sensorsRouter.get('/', requirePermission('viewOperations'), listSensorsHandler);
sensorsRouter.post('/', writeLimiter, requirePermission('createSensor'), validateBody(createSensorSchema), createSensorHandler);
