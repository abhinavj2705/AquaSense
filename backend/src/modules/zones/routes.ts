import { Router } from 'express';
import { validateBody } from '../../middleware/validate';
import { writeLimiter } from '../../middleware/rateLimit';
import { createZoneHandler, listZonesHandler } from './controller';
import { createZoneSchema } from './schema';

export const zonesRouter = Router();

zonesRouter.get('/', listZonesHandler);
zonesRouter.post('/', writeLimiter, validateBody(createZoneSchema), createZoneHandler);
