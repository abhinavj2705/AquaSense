import { timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import { env } from '../../config/env';
import { HttpError } from '../../utils/httpError';
import { can, forbidden, type Permission, type Principal } from './policy';
import { signIn } from './users';
import type { VerifyToken } from './verify';

export const principalOf = (res: Response): Principal => res.locals['principal'] as Principal;

/** Identifies the caller from a bearer token. Their status is checked by requireApproved. */
export function createAuthenticate(verify: VerifyToken): RequestHandler {
  return async (req, res, next) => {
    const [scheme, token] = (req.get('authorization') ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue');
    }
    res.locals['principal'] = await signIn(await verify(token));
    next();
  };
}

export const requireApproved: RequestHandler = (_req, res, next) => {
  const { status } = principalOf(res);
  if (status === 'PENDING') {
    throw new HttpError(403, 'ACCOUNT_PENDING', 'Your account is waiting for approval');
  }
  if (status === 'REJECTED') {
    throw new HttpError(403, 'ACCOUNT_REJECTED', 'Your account request was rejected');
  }
  next();
};

export function requirePermission(permission: Permission): RequestHandler {
  return (_req, res, next) => {
    if (!can(principalOf(res), permission)) throw forbidden();
    next();
  };
}

function isDevice(req: Request): boolean {
  const given = Buffer.from(req.get('x-device-key') ?? '');
  const expected = Buffer.from(env.DEVICE_API_KEY ?? '');
  return expected.length > 0 && given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Readings come from devices (their own key) or from a signed-in person using
 * the simulator. A device key grants nothing else.
 */
export function deviceOrUser(authenticate: RequestHandler): RequestHandler {
  return (req, res, next) => {
    if (req.get('x-device-key') !== undefined) {
      if (!isDevice(req)) throw new HttpError(401, 'UNAUTHENTICATED', 'Invalid device key');
      res.locals['device'] = true;
      return next();
    }
    return authenticate(req, res, next);
  };
}
