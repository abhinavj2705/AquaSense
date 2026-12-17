import { z } from 'zod';
import { documentIdSchema } from '../../utils/documentId';

const percent = z.number().min(1).max(100);
export const tankSchema = z
  .strictObject({
    warningPct: percent,
    criticalPct: percent,
    emergencyPct: percent,
    capacityLitres: z.number().positive().max(1_000_000_000).optional(),
  })
  .refine((t) => t.warningPct < t.criticalPct && t.criticalPct < t.emergencyPct, {
    message: 'Levels must rise: warning, then critical, then emergency',
    path: ['warningPct'],
  });

export const createSensorSchema = z.strictObject({
  deviceId: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(120),
  zoneId: documentIdSchema,
  type: z.enum(['flow', 'pressure', 'combined']),
  tank: tankSchema.optional(),
});

export type CreateSensorInput = z.infer<typeof createSensorSchema>;

export const listSensorsQuerySchema = z.object({
  zoneId: documentIdSchema.optional(),
  status: z.enum(['online', 'offline', 'maintenance']).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  cursor: documentIdSchema.optional(),
});

export type ListSensorsQuery = z.infer<typeof listSensorsQuerySchema>;
