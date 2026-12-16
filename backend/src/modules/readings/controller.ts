import type { RequestHandler } from 'express';
import { parseQuery } from '../../middleware/validate';
import { normalizeLimit } from '../../utils/pagination';
import type { IngestReadingInput } from './schema';
import type { ReadingsService } from './service';
import { listReadingsQuerySchema } from './schema';

export function ingestReadingHandler(service: ReadingsService): RequestHandler {
  return async (req, res) => {
    const result = await service.ingest(req.body as IngestReadingInput);
    res.status(result.duplicate ? 200 : 201).json({
      data: result.reading,
      meta: {
        duplicate: result.duplicate,
        eventCreated: result.eventCreated,
        alertCreated: result.alertCreated,
        detectionEventId: result.detectionEventId,
        alertId: result.alertId,
        alertSuppressedReason: result.alertSuppressedReason,
      },
    });
  };
}

export function listReadingsHandler(service: ReadingsService): RequestHandler {
  return async (req, res) => {
    const query = parseQuery(listReadingsQuerySchema, req.query);
    const limit = query.limit ?? normalizeLimit(undefined);
    const page = await service.list({
      limit,
      cursor: query.cursor ?? null,
      sensorId: query.sensorId ?? null,
      zoneId: query.zoneId ?? null,
    });
    res.json({ data: page.data, meta: { nextCursor: page.nextCursor } });
  };
}
