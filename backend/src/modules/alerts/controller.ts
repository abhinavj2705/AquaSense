import type { RequestHandler } from 'express';
import { parseQuery } from '../../middleware/validate';
import { normalizeLimit } from '../../utils/pagination';
import { listAlertsQuerySchema, alertIdParamsSchema } from './schema';
import type { AlertsService } from './service';

export function listAlertsHandler(service: AlertsService): RequestHandler {
  return async (req, res) => {
    const query = parseQuery(listAlertsQuerySchema, req.query);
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

export function acknowledgeAlertHandler(service: AlertsService): RequestHandler {
  return async (req, res) => {
    const { id } = alertIdParamsSchema.parse(req.params);
    const alert = await service.acknowledge(id);
    res.json({ data: alert });
  };
}

export function resolveAlertHandler(service: AlertsService): RequestHandler {
  return async (req, res) => {
    const { id } = alertIdParamsSchema.parse(req.params);
    const alert = await service.resolve(id);
    res.json({ data: alert });
  };
}
