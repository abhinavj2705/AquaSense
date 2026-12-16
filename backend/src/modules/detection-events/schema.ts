import { z } from 'zod';
import { documentIdSchema } from '../../utils/documentId';

export const listDetectionEventsQuerySchema = z.object({
  sensorId: documentIdSchema.optional(),
  zoneId: documentIdSchema.optional(),
  status: z.enum(['linked', 'suppressed', 'open']).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  cursor: documentIdSchema.optional(),
});

export type ListDetectionEventsQuery = z.infer<typeof listDetectionEventsQuerySchema>;
