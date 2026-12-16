/** What may be uploaded, by whom, and who may read it back. */
import { HttpError } from '../../utils/httpError';
import { forbidden, type Principal } from '../auth/policy';
import type { Attachment, Complaint } from '../complaints/rules';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES_PER_COMPLAINT = 10;

const starts = (bytes: Buffer, signature: number[], offset = 0) =>
  signature.every((value, index) => bytes[offset + index] === value);

/** Decided from the bytes themselves; the client's Content-Type is not trusted. */
export function detectType(bytes: Buffer): { type: string; extension: string } | null {
  if (starts(bytes, [0xff, 0xd8, 0xff])) return { type: 'image/jpeg', extension: 'jpg' };
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { type: 'image/png', extension: 'png' };
  }
  if (starts(bytes, [0x52, 0x49, 0x46, 0x46]) && starts(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return { type: 'image/webp', extension: 'webp' };
  }
  if (starts(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { type: 'application/pdf', extension: 'pdf' };
  return null;
}

/**
 * The kind of file this person may add now. Call only for a complaint they can
 * already see.
 */
export function uploadKind(principal: Principal, complaint: Complaint): Attachment['kind'] {
  const closed = complaint.status === 'verified' || complaint.status === 'rejected';
  if (closed) throw new HttpError(409, 'COMPLAINT_CLOSED', 'This complaint is closed');
  if (principal.role === 'CITIZEN') return 'report';
  if (principal.role === 'WORKER') {
    if (complaint.status !== 'accepted' && complaint.status !== 'in_progress') {
      throw forbidden('Accept the work before adding repair photos');
    }
    return 'repair';
  }
  return 'document';
}

/** Citizens get their own attachments back, never internal ones. */
export const visibleFiles = (principal: Principal, files: Attachment[] = []) =>
  principal.role === 'CITIZEN' ? files.filter((file) => file.kind === 'report') : files;
