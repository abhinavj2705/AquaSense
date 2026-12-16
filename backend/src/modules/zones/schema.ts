import { z } from 'zod';
import { documentIdSchema } from '../../utils/documentId';

const flowRangeSchema = z.strictObject({
  min: z.number().nonnegative(),
  max: z.number().positive(),
  unit: z.literal('L/min'),
});

const pressureRangeSchema = z.strictObject({
  min: z.number().nonnegative(),
  max: z.number().positive(),
  unit: z.literal('bar'),
});

/**
 * What detection needs from a STORED zone, which may have been edited outside
 * the API. Extra fields are ignored. Zod numbers already reject NaN/Infinity.
 */
export const storedZoneSchema = z.object({
  name: z.string().trim().min(1),
  status: z.enum(['active', 'inactive', 'maintenance']),
  expectedFlowRate: z
    .object(flowRangeSchema.shape)
    .refine((range) => range.min < range.max),
  expectedPressure: z
    .object(pressureRangeSchema.shape)
    .refine((range) => range.min < range.max),
});

export const createZoneSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).optional(),
    expectedFlowRate: flowRangeSchema,
    expectedPressure: pressureRangeSchema,
    status: z.enum(['active', 'inactive', 'maintenance']).default('active'),
  })
  .refine((value) => value.expectedFlowRate.min < value.expectedFlowRate.max, {
    message: 'expectedFlowRate.min must be less than expectedFlowRate.max',
    path: ['expectedFlowRate'],
  })
  .refine((value) => value.expectedPressure.min < value.expectedPressure.max, {
    message: 'expectedPressure.min must be less than expectedPressure.max',
    path: ['expectedPressure'],
  });

export type CreateZoneInput = z.infer<typeof createZoneSchema>;

export const listZonesQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(100).optional(),
  cursor: documentIdSchema.optional(),
});

export type ListZonesQuery = z.infer<typeof listZonesQuerySchema>;
