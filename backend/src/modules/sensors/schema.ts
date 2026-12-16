import { z } from 'zod';

export const createSensorSchema = z.strictObject({
  deviceId: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(120),
  zoneId: z.string().trim().min(1),
  type: z.enum(['flow', 'pressure', 'combined']),
});

export type CreateSensorInput = z.infer<typeof createSensorSchema>;

export const listSensorsQuerySchema = z.object({
  zoneId: z.string().trim().min(1).optional(),
  status: z.enum(['online', 'offline', 'maintenance']).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  cursor: z.string().min(1).optional(),
});

export type ListSensorsQuery = z.infer<typeof listSensorsQuerySchema>;
