import type { RequestHandler } from 'express';

/** For tests of behaviour other than access control. Auth is covered by auth.test.ts. */
export const asSuperAdmin: RequestHandler = (_req, res, next) => {
  res.locals['principal'] = {
    uid: 'test-super-admin',
    email: 'super@test.invalid',
    name: 'Test',
    role: 'SUPER_ADMIN',
    status: 'APPROVED',
    zoneIds: [],
  };
  next();
};
