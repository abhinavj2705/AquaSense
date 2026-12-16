import type { RequestHandler } from 'express';
import { parseQuery } from '../../middleware/validate';
import { normalizeLimit } from '../../utils/pagination';
import { listDetectionEventsQuerySchema } from './schema';
import type { DetectionEventsService } from './service';

export function listDetectionEventsHandler(service: DetectionEventsService): RequestHandler {
  return async (req, res) => {
    const query = parseQuery(listDetectionEventsQuerySchema, req.query);
    const limit = query.limit ?? normalizeLimit(undefined);
    const page = await service.list({
      limit,
      cursor: query.cursor ?? null,
      sensorId: query.sensorId ?? null,
      zoneId: query.zoneId ?? null,
      status: query.status ?? null,
    });
    res.json({ data: page.data, meta: { nextCursor: page.nextCursor } });
  };
}
