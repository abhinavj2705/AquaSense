import type { RequestHandler } from 'express';
import { principalOf } from '../auth/middleware';
import { zoneScope } from '../auth/policy';
import { parseQuery } from '../../middleware/validate';
import { normalizeLimit } from '../../utils/pagination';
import { listDetectionEventsQuerySchema } from './schema';
import type { DetectionEventsService } from './service';

export function listDetectionEventsHandler(service: DetectionEventsService): RequestHandler {
  return async (req, res) => {
    const query = parseQuery(listDetectionEventsQuerySchema, req.query);
    const zoneIds = zoneScope(principalOf(res), query.zoneId ?? null);
    if (zoneIds?.length === 0) {
      res.json({ data: [], meta: { nextCursor: null } });
      return;
    }
    const limit = query.limit ?? normalizeLimit(undefined);
    const page = await service.list({
      limit,
      cursor: query.cursor ?? null,
      sensorId: query.sensorId ?? null,
      zoneId: query.zoneId ?? null,
      zoneIds,
      status: query.status ?? null,
    });
    res.json({ data: page.data, meta: { nextCursor: page.nextCursor } });
  };
}
