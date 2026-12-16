import { z } from 'zod';
import { documentIdSchema } from '../../utils/documentId';

export const createSensorSchema = z.strictObject({
  deviceId: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(120),
  zoneId: documentIdSchema,
  type: z.enum(['flow', 'pressure', 'combined']),
});

export type CreateSensorInput = z.infer<typeof createSensorSchema>;

export const listSensorsQuerySchema = z.object({
  zoneId: documentIdSchema.optional(),
  status: z.enum(['online', 'offline', 'maintenance']).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  cursor: documentIdSchema.optional(),
});

export type ListSensorsQuery = z.infer<typeof listSensorsQuerySchema>;
