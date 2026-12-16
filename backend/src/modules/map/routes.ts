/** The network schematic. Served behind sign-in: pipe layouts are not public. */
import { Router, type RequestHandler } from 'express';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { apiLimiter } from '../../middleware/rateLimit';
import { requireApproved, requirePermission } from '../auth/middleware';

// The same relative place from src/ and from dist/.
const FILE = join(__dirname, '../../../assets/network-map.json');

export function createMapRouter(authenticate: RequestHandler): Router {
  const router = Router();
  router.get('/network-map', apiLimiter, authenticate, requireApproved, requirePermission('viewOperations'), async (_req, res) => {
    res.set('cache-control', 'private, max-age=300').type('json').send(`{"data":${await readFile(FILE, 'utf8')}}`);
  });
  return router;
}
