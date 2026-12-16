import { Router } from 'express';
import { validateBody } from '../../middleware/validate';
import { createSensorHandler, listSensorsHandler } from './controller';
import { createSensorSchema } from './schema';

export const sensorsRouter = Router();

sensorsRouter.get('/', listSensorsHandler);
sensorsRouter.post('/', validateBody(createSensorSchema), createSensorHandler);
