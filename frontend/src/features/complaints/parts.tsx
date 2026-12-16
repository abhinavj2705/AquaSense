import { useState, type ReactNode } from 'react';
import type { Complaint, ComplaintChange, ComplaintStatus } from '../../shared/api/types.ts';
import { Files } from './Files.tsx';
import { api } from '../../shared/api/index.ts';

export const STATUS_LABELS: Record<ComplaintStatus, string> = {
  submitted: 'Submitted',
  assigned: 'Assigned',
  accepted: 'Accepted',
  in_progress: 'In progress',
  completed: 'Awaiting verification',
  verified: 'Resolved',
  rejected: 'Not accepted',
};

const TONES: Record<ComplaintStatus, string> = {
  submitted: 'warning',
  assigned: 'warning',
  accepted: 'warning',
  in_progress: 'warning',
  completed: 'critical',
  verified: 'good',
  rejected: 'neutral',
};

export const isOpen = (c: Complaint) => c.status !== 'verified' && c.status !== 'rejected';
export const when = (at: string) => new Date(at).toLocaleString();

/** One complaint with its history; `children` are the actions for this viewer. */
export function ComplaintCard({ complaint: c, children, add, onUploaded }: {
  complaint: Complaint;
  children?: ReactNode;
  add?: string | undefined;
  onUploaded?: () => void;
}) {
  return (
    <section className="card complaint">
      <p className="row">
        <span className={`badge ${TONES[c.status]}`}>{STATUS_LABELS[c.status]}</span>
        <span className="badge neutral">{c.priority} priority</span>
      </p>
      <h2>{c.category[0]!.toUpperCase() + c.category.slice(1)} · {c.zoneName}</h2>
      <p>{c.description}</p>
      <p className="muted">{c.location} · reported {when(c.createdAt)}</p>
      {c.workerName && <p className="muted">Assigned to {c.workerName}</p>}
      <details>
        <summary>History ({c.updates.length})</summary>
        <ol className="notes">
          {c.updates.map((u, i) => (
            <li key={i}>
              {STATUS_LABELS[u.status]} · {when(u.at)}
              {u.note && <><br /><span className="muted">{u.note}</span></>}
            </li>
          ))}
        </ol>
      </details>
      <Files complaint={c} add={add} onUploaded={onUploaded} />
      {children}
    </section>
  );
}

/** Sends one change, keeping the error next to the card it belongs to. */
export function useChange(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function change(id: string, input: ComplaintChange) {
    setBusy(true);
    setError('');
    try {
      await api.changeComplaint(id, input);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }
  return { change, busy, error };
}
