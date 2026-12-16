import { Router } from 'express';
import { validateBody } from '../../middleware/validate';
import { createZoneHandler, listZonesHandler } from './controller';
import { createZoneSchema } from './schema';

export const zonesRouter = Router();

zonesRouter.get('/', listZonesHandler);
zonesRouter.post('/', validateBody(createZoneSchema), createZoneHandler);
