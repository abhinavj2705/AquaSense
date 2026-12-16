import type { ErrorRequestHandler, Request, Response } from 'express';
import { ZodError } from 'zod';
import { HttpError } from '../utils/httpError';
import { env } from '../config/env';

interface ParserErrorShape {
  type?: unknown;
  status?: unknown;
  statusCode?: unknown;
}

function getStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') {
    return null;
  }
  const e = err as ParserErrorShape;
  if (typeof e.status === 'number') {
    return e.status;
  }
  if (typeof e.statusCode === 'number') {
    return e.statusCode;
  }
  return null;
}

function respond(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ error: { code, message } });
}

/**
 * Central error handler. Produces the standard error envelope:
 *   { "error": { "code": string, "message": string, "details"?: unknown } }
 *
 * Security: never logs raw request bodies or full parser errors, and never
 * returns stack traces or internal implementation details to clients.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof HttpError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request',
        details: err.issues,
      },
    });
    return;
  }

  // body-parser errors: malformed JSON -> 400, too large -> 413.
  // Do not log the parser error object (it can contain the raw body).
  const parserType = err && typeof err === 'object' ? (err as ParserErrorShape).type : undefined;
  if (parserType === 'entity.parse.failed') {
    logSanitized(req, 400, 'INVALID_JSON');
    respond(res, 400, 'INVALID_JSON', 'Malformed JSON in request body');
    return;
  }
  if (parserType === 'entity.too.large') {
    logSanitized(req, 413, 'PAYLOAD_TOO_LARGE');
    respond(res, 413, 'PAYLOAD_TOO_LARGE', 'Request payload too large');
    return;
  }

  const status = getStatus(err);
  if (status !== null && status >= 400 && status < 500) {
    const code = status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST';
    const message = status === 413 ? 'Request payload too large' : 'Bad request';
    logSanitized(req, status, code);
    respond(res, status, code, message);
    return;
  }

  logSanitized(req, 500, 'INTERNAL', err instanceof Error ? err.name : 'UnknownError');
  respond(res, 500, 'INTERNAL', 'Internal server error');
};

/**
 * Log only method, path, status and a stable code. Never log the error object,
 * request body, headers, or credential material.
 */
function logSanitized(req: Request, status: number, code: string, detail?: string): void {
  if (env.NODE_ENV === 'test') {
    return;
  }
  const suffix = detail ? ` (${detail})` : '';
  // eslint-disable-next-line no-console
  console.error(`[error] ${req.method} ${req.path} -> ${status} ${code}${suffix}`);
}
