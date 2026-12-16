import { useState } from 'react';
import { api } from '../../shared/api/index.ts';
import type { Complaint, Worker } from '../../shared/api/types.ts';
import { Async, Card, EmptyState, PageHeader } from '../../shared/components/ui.tsx';
import { useApi } from '../../shared/lib/useApi.ts';
import { ComplaintCard, isOpen, useChange } from './parts.tsx';

function Triage({ complaint: c, workers, onDone }: { complaint: Complaint; workers: Worker[]; onDone: () => void }) {
  const { change, busy, error } = useChange(onDone);
  const [workerUid, setWorker] = useState(c.workerUid ?? '');
  const [priority, setPriority] = useState(c.priority);
  const [note, setNote] = useState('');
  const local = workers.filter((w) => w.zoneIds.includes(c.zoneId));
  const assignable = ['submitted', 'assigned', 'accepted', 'in_progress'].includes(c.status);
  const needsNote = c.status === 'submitted' || c.status === 'completed';

  return (
    <ComplaintCard complaint={c} add={isOpen(c) ? 'Attach a document' : undefined} onUploaded={onDone}>
      {assignable && (
        <div className="fields">
          <label className="field">
            <span>Worker</span>
            <select value={workerUid} onChange={(e) => setWorker(e.target.value)}>
              <option value="">{local.length ? 'Choose a worker' : 'No worker covers this area'}</option>
              {local.map((w) => <option key={w.uid} value={w.uid}>{w.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Priority</span>
            <select value={priority} onChange={(e) => setPriority(e.target.value as Complaint['priority'])}>
              <option value="low">low</option><option value="normal">normal</option><option value="high">high</option>
            </select>
          </label>
        </div>
      )}
      {needsNote && (
        <label className="field">
          <span>{c.status === 'submitted' ? 'Reason, if not accepting' : 'What still needs doing, if sending back'}</span>
          <input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
        </label>
      )}
      <div className="actions">
        {assignable && (
          <button className="primary" disabled={busy || !workerUid} onClick={() => change(c.id, { action: 'assign', workerUid, priority })}>
            {c.workerUid ? 'Reassign' : 'Assign'}
          </button>
        )}
        {c.status === 'submitted' && (
          <button disabled={busy || !note.trim()} onClick={() => change(c.id, { action: 'reject', note })}>Do not accept</button>
        )}
        {c.status === 'completed' && (
          <>
            <button className="primary" disabled={busy} onClick={() => change(c.id, { action: 'verify' })}>Verify completion</button>
            <button disabled={busy || !note.trim()} onClick={() => change(c.id, { action: 'reopen', note })}>Send back</button>
          </>
        )}
      </div>
      {error && <p className="notice critical" role="alert">{error}</p>}
    </ComplaintCard>
  );
}

export function Complaints() {
  const complaints = useApi(api.complaints);
  const workers = useApi(api.workers);
  const [showClosed, setShowClosed] = useState(false);
  const refresh = () => { complaints.refresh(); workers.refresh(); };

  return (
    <>
      <PageHeader title="Complaints" subtitle="Citizen reports, work allocation and repair verification">
        <button aria-pressed={showClosed} onClick={() => setShowClosed(!showClosed)}>Show closed</button>
        <button onClick={refresh}>Refresh</button>
      </PageHeader>
      <Async result={complaints}>
        {({ data }) => {
          const shown = data.filter((c) => showClosed || isOpen(c));
          return shown.length === 0 ? (
            <Card><EmptyState title="No open complaints" hint="Reports from citizens in your region appear here." /></Card>
          ) : (
            <div className="grid-two">
              {shown.map((c) => (
                <Triage key={`${c.id}-${c.updatedAt}-${c.files?.length}`} complaint={c} workers={workers.data?.data ?? []} onDone={refresh} />
              ))}
            </div>
          );
        }}
      </Async>
    </>
  );
}
