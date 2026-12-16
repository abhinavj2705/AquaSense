import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { documentIdSchema } from '../../utils/documentId';
import { apiLimiter, writeLimiter } from '../../middleware/rateLimit';
import { principalOf, requireApproved, requirePermission } from '../auth/middleware';
import { ACTIONS, CATEGORIES, forViewer, PRIORITIES } from './rules';
import { changeComplaint, createComplaint, listAreas, listComplaints, listWorkers } from './service';

const createSchema = z.strictObject({
  category: z.enum(CATEGORIES),
  description: z.string().trim().min(10).max(1000),
  location: z.string().trim().min(3).max(200),
  zoneId: documentIdSchema,
});

const changeSchema = z.strictObject({
  action: z.enum(ACTIONS),
  note: z.string().trim().min(1).max(1000).optional(),
  workerUid: documentIdSchema.optional(),
  priority: z.enum(PRIORITIES).optional(),
});

export function createComplaintsRouter(authenticate: RequestHandler): Router {
  const router = Router();
  const signedIn = [apiLimiter, authenticate, requireApproved];

  router.get('/areas', ...signedIn, async (_req, res) => {
    res.json({ data: await listAreas() });
  });
  router.get('/workers', ...signedIn, requirePermission('manageComplaints'), async (_req, res) => {
    res.json({ data: await listWorkers(principalOf(res)) });
  });
  router.get('/complaints', ...signedIn, async (_req, res) => {
    const principal = principalOf(res);
    const complaints = await listComplaints(principal);
    res.json({ data: complaints.map((c) => forViewer(principal, c)) });
  });
  router.post('/complaints', writeLimiter, ...signedIn, requirePermission('reportIssue'), async (req, res) => {
    const principal = principalOf(res);
    const complaint = await createComplaint(principal, createSchema.parse(req.body));
    res.status(201).json({ data: forViewer(principal, complaint) });
  });
  router.patch('/complaints/:id', writeLimiter, ...signedIn, async (req, res) => {
    const id = documentIdSchema.parse(req.params['id']);
    const principal = principalOf(res);
    const changed = await changeComplaint(principal, id, changeSchema.parse(req.body));
    res.json({ data: forViewer(principal, changed) });
  });
  return router;
}
