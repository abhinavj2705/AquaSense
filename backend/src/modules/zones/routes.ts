import { Router } from 'express';
import { requirePermission } from '../auth/middleware';
import { validateBody } from '../../middleware/validate';
import { writeLimiter } from '../../middleware/rateLimit';
import { createZoneHandler, listZonesHandler } from './controller';
import { createZoneSchema } from './schema';

export const zonesRouter = Router();

zonesRouter.get('/', requirePermission('viewOperations'), listZonesHandler);
zonesRouter.post('/', writeLimiter, requirePermission('createZone'), validateBody(createZoneSchema), createZoneHandler);
