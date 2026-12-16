import { randomUUID } from 'node:crypto';
import express, { Router, type RequestHandler } from 'express';
import { getDbOrHttp } from '../../lib/db';
import type { FileStore } from '../../lib/fileStore';
import { apiLimiter, writeLimiter } from '../../middleware/rateLimit';
import { documentIdSchema } from '../../utils/documentId';
import { HttpError } from '../../utils/httpError';
import { principalOf, requireApproved } from '../auth/middleware';
import type { Attachment } from '../complaints/rules';
import { addAttachment, getComplaint } from '../complaints/service';
import { detectType, MAX_FILE_BYTES, MAX_FILES_PER_COMPLAINT, stripJpegMetadata, uploadKind, visibleFiles } from './rules';

export function createFilesRouter(authenticate: RequestHandler, store: FileStore | null): Router {
  const router = Router();
  const signedIn = [apiLimiter, authenticate, requireApproved];
  const requireStore = () => {
    if (!store) throw new HttpError(503, 'STORAGE_UNAVAILABLE', 'File storage is not configured');
    return store;
  };

  // The body is read only after the caller is known and approved.
  router.post(
    '/complaints/:id/files',
    writeLimiter,
    ...signedIn,
    express.raw({ type: () => true, limit: MAX_FILE_BYTES }),
    async (req, res) => {
      const id = documentIdSchema.parse(req.params['id']);
      const principal = principalOf(res);
      const complaint = await getComplaint(principal, id);
      const kind = uploadKind(principal, complaint);
      const files = requireStore();

      const sent = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const body = stripJpegMetadata(sent);
      const detected = detectType(body);
      if (!detected) {
        throw new HttpError(415, 'UNSUPPORTED_FILE', 'Only JPEG, PNG, WebP and PDF files are accepted');
      }
      if ((complaint.files?.length ?? 0) >= MAX_FILES_PER_COMPLAINT) {
        throw new HttpError(409, 'TOO_MANY_FILES', `At most ${MAX_FILES_PER_COMPLAINT} files per complaint`);
      }
      // The name and key are generated here; nothing from the client is used.
      const fileId = randomUUID();
      const attachment: Attachment = {
        id: fileId,
        kind,
        name: `${kind}-${fileId.slice(0, 8)}.${detected.extension}`,
        type: detected.type,
        size: body.length,
        key: `complaints/${id}/${fileId}.${detected.extension}`,
        uploadedBy: principal.uid,
        uploadedAt: new Date().toISOString(),
      };
      await files.put(attachment.key, body, attachment.type);
      await addAttachment(getDbOrHttp(), id, attachment, MAX_FILES_PER_COMPLAINT);
      const { key: _key, uploadedBy: _by, ...shown } = attachment;
      res.status(201).json({ data: shown });
    },
  );

  router.get('/complaints/:id/files/:fileId', ...signedIn, async (req, res) => {
    const id = documentIdSchema.parse(req.params['id']);
    const principal = principalOf(res);
    const complaint = await getComplaint(principal, id);
    const file = visibleFiles(principal, complaint.files).find((f) => f.id === req.params['fileId']);
    if (!file) throw new HttpError(404, 'FILE_NOT_FOUND', 'No such file');
    const body = await requireStore().get(file.key);
    res.set({
      'content-type': file.type,
      'content-disposition': `attachment; filename="${file.name}"`,
      'cache-control': 'private, no-store',
    });
    res.send(body);
  });
  return router;
}
