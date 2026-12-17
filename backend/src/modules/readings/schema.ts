import { z } from 'zod';
import { documentIdSchema } from '../../utils/documentId';

const finiteNonNegative = z.number().finite().nonnegative();

export const ingestReadingSchema = z
  .strictObject({
    sensorId: documentIdSchema.optional(),
    deviceId: z.string().trim().min(1).max(100).optional(),
    flowRate: finiteNonNegative.max(1_000_000),
    pressure: finiteNonNegative.max(10_000),
    // Optional: sent only by devices that have these sensors.
    tankLevelPct: z.number().min(0).max(100).optional(),
    downstreamFlowRate: finiteNonNegative.max(1_000_000).optional(),
    // Optional device-measured time. Server ingestion time is never accepted
    // from the client (unknown fields are rejected by strictObject).
    recordedAt: z.iso.datetime({ offset: true }).optional(),
    // Required idempotency key, unique per sensor. Not trimmed: two different
    // strings are always two different readings.
    clientReadingId: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9._:-]+$/, 'Only letters, digits, ".", "_", ":" and "-" are allowed'),
  })
  .refine(
    (value) =>
      Number(value.sensorId !== undefined) + Number(value.deviceId !== undefined) === 1,
    {
      message: 'Provide exactly one of sensorId or deviceId',
      path: ['sensorId'],
    },
  );

export type IngestReadingInput = z.infer<typeof ingestReadingSchema>;

export const listReadingsQuerySchema = z.object({
  sensorId: documentIdSchema.optional(),
  zoneId: documentIdSchema.optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  cursor: documentIdSchema.optional(),
});

export type ListReadingsQuery = z.infer<typeof listReadingsQuerySchema>;
