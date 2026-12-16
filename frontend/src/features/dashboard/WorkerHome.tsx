import { useState } from 'react';
import { useUser } from '../auth/AuthGate.tsx';
import { api } from '../../shared/api/index.ts';
import type { Complaint } from '../../shared/api/types.ts';
import { Async, Card, EmptyState, PageHeader, StatCard } from '../../shared/components/ui.tsx';
import { useApi } from '../../shared/lib/useApi.ts';
import { ComplaintCard, isOpen, useChange } from '../complaints/parts.tsx';
import { RaiseTicket } from '../complaints/RaiseTicket.tsx';

const RANK = { high: 0, normal: 1, low: 2 };

function Job({ job, onDone }: { job: Complaint; onDone: () => void }) {
  const { change, busy, error } = useChange(onDone);
  const [note, setNote] = useState('');
  return (
    <ComplaintCard
      complaint={job}
      add={job.status === 'accepted' || job.status === 'in_progress' ? 'Add a repair photo' : undefined}
      onUploaded={onDone}
    >
      {job.status === 'assigned' && (
        <button className="primary" disabled={busy} onClick={() => change(job.id, { action: 'accept' })}>Accept work</button>
      )}
      {job.status === 'accepted' && (
        <button className="primary" disabled={busy} onClick={() => change(job.id, { action: 'start' })}>Start work</button>
      )}
      {job.status === 'in_progress' && (
        <>
          <label className="field">
            <span>Repair notes (required)</span>
            <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button className="primary" disabled={busy || !note.trim()} onClick={() => change(job.id, { action: 'complete', note })}>
            Mark complete
          </button>
        </>
      )}
      {error && <p className="notice critical" role="alert">{error}</p>}
    </ComplaintCard>
  );
}

export function WorkerHome() {
  const { name, uid } = useUser();
  const jobs = useApi(api.complaints);
  return (
    <>
      <PageHeader title="My work" subtitle={`Welcome, ${name}. Tasks assigned to you, most urgent first.`}>
        <button onClick={jobs.refresh}>Refresh</button>
      </PageHeader>
      <Async result={jobs}>
        {({ data }) => {
          const mine = data.filter((c) => c.workerUid === uid);
          const active = mine.filter((c) => isOpen(c) && c.status !== 'completed').sort((a, b) => RANK[a.priority] - RANK[b.priority]);
          const history = mine.filter((c) => !active.includes(c));
          const raised = data.filter((c) => c.citizenUid === uid && c.workerUid !== uid);
          return (
            <>
              <div className="grid-cards">
                <StatCard icon="complaints" label="To do" value={active.length} />
                <StatCard icon="alerts" label="High priority" value={active.filter((c) => c.priority === 'high').length} />
                <StatCard icon="check" label="Submitted or closed" value={history.length} />
              </div>
              {active.length === 0 && <Card><EmptyState title="No work assigned" hint="Your supervisor assigns tasks to you." /></Card>}
              {active.length > 0 && <div className="grid-two">{active.map((c) => <Job key={`${c.id}-${c.updatedAt}-${c.files?.length}`} job={c} onDone={jobs.refresh} />)}</div>}
              {history.length > 0 && <h2>Work history</h2>}
              {history.length > 0 && <div className="grid-two">{history.map((c) => <ComplaintCard key={c.id} complaint={c} />)}</div>}
              {raised.length > 0 && <h2>Tickets I raised</h2>}
              {raised.length > 0 && <div className="grid-two">{raised.map((c) => <ComplaintCard key={c.id} complaint={c} />)}</div>}
            </>
          );
        }}
      </Async>
      <RaiseTicket onRaised={jobs.refresh} />
    </>
  );
}
