import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { documentIdSchema } from '../../utils/documentId';
import { apiLimiter, writeLimiter } from '../../middleware/rateLimit';
import { principalOf, requireApproved, requirePermission } from './middleware';
import { MAX_ZONES, ROLES } from './policy';
import { listAudit, listSignIns, listUsers, setAccess } from './users';

const accessSchema = z.strictObject({
  status: z.enum(['APPROVED', 'REJECTED']),
  role: z.enum(ROLES).optional(),
  zoneIds: z.array(documentIdSchema).max(MAX_ZONES).default([]),
});

export function createAuthRouter(authenticate: RequestHandler): Router {
  const router = Router();
  // The only route a pending or rejected account may call.
  router.get('/me', apiLimiter, authenticate, (_req, res) => {
    res.json({ data: principalOf(res) });
  });

  const manage = [apiLimiter, authenticate, requireApproved, requirePermission('manageUsers')];
  router.get('/users', ...manage, async (_req, res) => {
    res.json({ data: await listUsers(principalOf(res)) });
  });
  router.patch('/users/:uid/access', writeLimiter, ...manage, async (req, res) => {
    const uid = documentIdSchema.parse(req.params['uid']);
    const user = await setAccess(principalOf(res).uid, uid, accessSchema.parse(req.body));
    res.json({ data: user });
  });
  router.get('/sign-ins', apiLimiter, authenticate, requireApproved, requirePermission('viewAudit'), async (_req, res) => {
    res.json({ data: await listSignIns() });
  });
  router.get('/audit', apiLimiter, authenticate, requireApproved, requirePermission('viewAudit'), async (_req, res) => {
    res.json({ data: await listAudit() });
  });
  return router;
}
