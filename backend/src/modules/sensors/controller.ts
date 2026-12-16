import type { RequestHandler } from 'express';
import { principalOf } from '../auth/middleware';
import { assertZone, zoneScope } from '../auth/policy';
import { parseQuery } from '../../middleware/validate';
import { normalizeLimit } from '../../utils/pagination';
import { createSensor, listSensors } from './service';
import { createSensorSchema, listSensorsQuerySchema } from './schema';

export const createSensorHandler: RequestHandler = async (req, res) => {
  const input = createSensorSchema.parse(req.body);
  assertZone(principalOf(res), input.zoneId);
  const sensor = await createSensor(input);
  res.status(201).json({ data: sensor });
};

export const listSensorsHandler: RequestHandler = async (req, res) => {
  const query = parseQuery(listSensorsQuerySchema, req.query);
  const zoneIds = zoneScope(principalOf(res), query.zoneId ?? null);
  if (zoneIds?.length === 0) {
    res.json({ data: [], meta: { nextCursor: null } });
    return;
  }
  const limit = query.limit ?? normalizeLimit(undefined);
  const page = await listSensors({
    limit,
    cursor: query.cursor ?? null,
    zoneId: query.zoneId ?? null,
    zoneIds,
    status: query.status ?? null,
  });
  res.json({ data: page.data, meta: { nextCursor: page.nextCursor } });
};
