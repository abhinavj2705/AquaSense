/** Who may see and move a complaint. Pure functions, so they are easy to test. */
import { HttpError } from '../../utils/httpError';
import { assertZone, can, forbidden, type Principal } from '../auth/policy';

export const CATEGORIES = ['leak', 'supply', 'quality', 'other'] as const;
export const PRIORITIES = ['low', 'normal', 'high'] as const;
export const ACTIONS = ['assign', 'accept', 'start', 'complete', 'verify', 'reopen', 'reject'] as const;
export type Action = (typeof ACTIONS)[number];
export type ComplaintStatus =
  | 'submitted'
  | 'assigned'
  | 'accepted'
  | 'in_progress'
  | 'completed'
  | 'verified'
  | 'rejected';

export interface ComplaintUpdate {
  status: ComplaintStatus;
  at: string;
  byRole: string;
  note: string | null;
}

export interface Attachment {
  id: string;
  /** report: from the citizen; repair: from the worker; document: from a manager. */
  kind: 'report' | 'repair' | 'document';
  name: string;
  type: string;
  size: number;
  /** Object key in storage. Never sent to clients. */
  key: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface Complaint {
  files?: Attachment[];
  id: string;
  citizenUid: string;
  category: (typeof CATEGORIES)[number];
  description: string;
  location: string;
  zoneId: string;
  zoneName: string;
  priority: (typeof PRIORITIES)[number];
  status: ComplaintStatus;
  workerUid: string | null;
  workerName: string | null;
  updates: ComplaintUpdate[];
  createdAt: string;
  updatedAt: string;
}

const RULES: Record<Action, { from: ComplaintStatus[]; to: ComplaintStatus; noteRequired?: true }> = {
  assign: { from: ['submitted', 'assigned', 'accepted', 'in_progress'], to: 'assigned' },
  accept: { from: ['assigned'], to: 'accepted' },
  start: { from: ['accepted'], to: 'in_progress' },
  complete: { from: ['in_progress'], to: 'completed', noteRequired: true },
  verify: { from: ['completed'], to: 'verified' },
  reopen: { from: ['completed'], to: 'in_progress', noteRequired: true },
  reject: { from: ['submitted'], to: 'rejected', noteRequired: true },
};

const WORKER_ACTIONS: Action[] = ['accept', 'start', 'complete'];

/** The status the complaint moves to. Throws unless this person may do this now. */
export function nextStatus(
  principal: Principal,
  complaint: Complaint,
  action: Action,
  note: string | undefined,
): ComplaintStatus {
  if (WORKER_ACTIONS.includes(action)) {
    if (!can(principal, 'workComplaints') || complaint.workerUid !== principal.uid) {
      throw forbidden('Only the assigned worker can do this');
    }
    // A worker moved out of the region loses the work with it.
    assertZone(principal, complaint.zoneId);
  } else {
    if (!can(principal, 'manageComplaints')) throw forbidden();
    assertZone(principal, complaint.zoneId);
  }
  const rule = RULES[action];
  if (!rule.from.includes(complaint.status)) {
    throw new HttpError(409, 'INVALID_TRANSITION', `Cannot ${action} a ${complaint.status} complaint`);
  }
  if (rule.noteRequired && !note) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'A note is required');
  }
  return rule.to;
}

/**
 * What a citizen is shown: progress, not internal operations. No staff identity
 * and no staff notes, except the reason for a rejection.
 */
export function forViewer(principal: Principal, complaint: Complaint) {
  // Storage keys and uploader ids stay on the server.
  const shown = (complaint.files ?? [])
    .filter((file) => principal.role !== 'CITIZEN' || file.kind === 'report')
    .map(({ key: _key, uploadedBy: _by, ...file }) => file);
  if (principal.role !== 'CITIZEN') return { ...complaint, files: shown };
  return {
    ...complaint,
    files: shown,
    workerUid: null,
    workerName: null,
    updates: complaint.updates.map((update) => ({
      ...update,
      note: update.status === 'rejected' ? update.note : null,
    })),
  };
}
