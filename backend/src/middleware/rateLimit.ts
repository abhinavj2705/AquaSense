import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env';

/** Rate-limit responses use the standard API error envelope. */
const rateLimitHandler: RequestHandler = (_req, res) => {
  res.status(429).json({
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests, please try again later.',
    },
  });
};

const sharedOptions = {
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  standardHeaders: 'draft-7' as const,
  legacyHeaders: false,
  handler: rateLimitHandler,
};

/** General limiter for API reads/writes. Health routes are intentionally excluded. */
export const apiLimiter = rateLimit({
  ...sharedOptions,
  limit: env.RATE_LIMIT_MAX,
});

/** Stricter limiter for state-changing requests (POST/PUT/PATCH/DELETE). */
export const writeLimiter = rateLimit({
  ...sharedOptions,
  limit: env.WRITE_RATE_LIMIT_MAX,
});
