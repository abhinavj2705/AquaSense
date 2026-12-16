import { Router } from 'express';
import { validateBody } from '../../middleware/validate';
import { writeLimiter } from '../../middleware/rateLimit';
import { createSensorHandler, listSensorsHandler } from './controller';
import { createSensorSchema } from './schema';

export const sensorsRouter = Router();

sensorsRouter.get('/', listSensorsHandler);
sensorsRouter.post('/', writeLimiter, validateBody(createSensorSchema), createSensorHandler);
