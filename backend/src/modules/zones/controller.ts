import type { RequestHandler } from 'express';
import { parseQuery } from '../../middleware/validate';
import { normalizeLimit } from '../../utils/pagination';
import { principalOf } from '../auth/middleware';
import { zoneScope } from '../auth/policy';
import { createZone, getZones, listZones } from './service';
import { createZoneSchema, listZonesQuerySchema } from './schema';

export const createZoneHandler: RequestHandler = async (req, res) => {
  const input = createZoneSchema.parse(req.body);
  const zone = await createZone(input);
  res.status(201).json({ data: zone });
};

export const listZonesHandler: RequestHandler = async (req, res) => {
  const query = parseQuery(listZonesQuerySchema, req.query);
  const limit = query.limit ?? normalizeLimit(undefined);
  const zoneIds = zoneScope(principalOf(res), null);
  if (zoneIds) {
    // A region is at most 30 zones, so it is one page.
    res.json({ data: await getZones(zoneIds), meta: { nextCursor: null } });
    return;
  }
  const page = await listZones({ limit, cursor: query.cursor ?? null });
  res.json({ data: page.data, meta: { nextCursor: page.nextCursor } });
};
