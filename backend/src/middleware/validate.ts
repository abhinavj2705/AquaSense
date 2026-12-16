import type { RequestHandler } from 'express';
import { z, type ZodTypeAny } from 'zod';
import { HttpError } from '../utils/httpError';

/**
 * Validate and replace `req.body` with the parsed value.
 * Unknown fields are rejected because module schemas use z.strictObject().
 */
export function validateBody(schema: ZodTypeAny): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid request body', result.error.issues));
      return;
    }
    req.body = result.data;
    next();
  };
}

/**
 * Validate query parameters and return the typed, parsed value.
 * Throws HttpError (forwarded to the central handler by Express 5) on failure.
 */
export function parseQuery<S extends ZodTypeAny>(schema: S, query: unknown): z.infer<S> {
  const result = schema.safeParse(query);
  if (!result.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid query parameters', result.error.issues);
  }
  return result.data;
}
