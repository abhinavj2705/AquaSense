import { z } from 'zod';
import { documentIdSchema } from '../../utils/documentId';

export const listAlertsQuerySchema = z.object({
  sensorId: documentIdSchema.optional(),
  zoneId: documentIdSchema.optional(),
  status: z.enum(['active', 'acknowledged', 'resolved']).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  cursor: documentIdSchema.optional(),
});

export type ListAlertsQuery = z.infer<typeof listAlertsQuerySchema>;

export const alertIdParamsSchema = z.object({
  id: documentIdSchema,
});
