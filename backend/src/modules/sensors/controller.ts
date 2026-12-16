import type { RequestHandler } from 'express';
import { parseQuery } from '../../middleware/validate';
import { normalizeLimit } from '../../utils/pagination';
import { createSensor, listSensors } from './service';
import { createSensorSchema, listSensorsQuerySchema } from './schema';

export const createSensorHandler: RequestHandler = async (req, res) => {
  const input = createSensorSchema.parse(req.body);
  const sensor = await createSensor(input);
  res.status(201).json({ data: sensor });
};

export const listSensorsHandler: RequestHandler = async (req, res) => {
  const query = parseQuery(listSensorsQuerySchema, req.query);
  const limit = query.limit ?? normalizeLimit(undefined);
  const page = await listSensors({
    limit,
    cursor: query.cursor ?? null,
    zoneId: query.zoneId ?? null,
    status: query.status ?? null,
  });
  res.json({ data: page.data, meta: { nextCursor: page.nextCursor } });
};
