import type { RequestHandler, Response } from 'express';
import { principalOf } from '../auth/middleware';
import { assertZone, zoneScope } from '../auth/policy';
import { recordAudit, zoneOf } from '../auth/users';
import { parseQuery } from '../../middleware/validate';
import { normalizeLimit } from '../../utils/pagination';
import { listAlertsQuerySchema, alertIdParamsSchema } from './schema';
import type { AlertsService } from './service';

export function listAlertsHandler(service: AlertsService): RequestHandler {
  return async (req, res) => {
    const query = parseQuery(listAlertsQuerySchema, req.query);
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

/** Refused before acting, so an alert outside the region is never changed. */
async function assertAlertInRegion(res: Response, id: string): Promise<void> {
  const principal = principalOf(res);
  if (principal.role !== 'SUPER_ADMIN') assertZone(principal, await zoneOf('alerts', id));
}

export function acknowledgeAlertHandler(service: AlertsService): RequestHandler {
  return async (req, res) => {
    const { id } = alertIdParamsSchema.parse(req.params);
    await assertAlertInRegion(res, id);
    const alert = await service.acknowledge(id);
    await recordAudit(principalOf(res), 'ALERT_ACKNOWLEDGED', id);
    res.json({ data: alert });
  };
}

export function resolveAlertHandler(service: AlertsService): RequestHandler {
  return async (req, res) => {
    const { id } = alertIdParamsSchema.parse(req.params);
    await assertAlertInRegion(res, id);
    const alert = await service.resolve(id);
    await recordAudit(principalOf(res), 'ALERT_RESOLVED', id);
    res.json({ data: alert });
  };
}
