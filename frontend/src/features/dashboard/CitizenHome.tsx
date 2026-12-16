import { useUser } from '../auth/AuthGate.tsx';
import { api } from '../../shared/api/index.ts';
import { RaiseTicket } from '../complaints/RaiseTicket.tsx';
import { Async, Card, EmptyState, PageHeader, StatCard } from '../../shared/components/ui.tsx';
import { useApi } from '../../shared/lib/useApi.ts';
import { ComplaintCard, isOpen } from '../complaints/parts.tsx';

export function CitizenHome() {
  const { name } = useUser();
  const complaints = useApi(api.complaints);

  return (
    <>
      <PageHeader title="Citizen services" subtitle={`Welcome, ${name}. Raise a ticket for a water problem and follow its progress.`}>
        <button onClick={complaints.refresh}>Refresh</button>
      </PageHeader>
      <div className="grid-cards">
        <StatCard icon="complaints" label="Open tickets" value={complaints.data?.data.filter(isOpen).length ?? '…'} />
        <StatCard icon="check" label="Resolved" value={complaints.data?.data.filter((c) => c.status === 'verified').length ?? '…'} />
      </div>
      <RaiseTicket onRaised={complaints.refresh} />
      <h2>My tickets</h2>
      <Async result={complaints}>
        {({ data }) =>
          data.length === 0 ? (
            <Card><EmptyState title="No tickets yet" hint="Tickets you raise appear here with their status." /></Card>
          ) : (
            <div className="grid-two">{data.map((c) => (
              <ComplaintCard
                key={c.id}
                complaint={c}
                add={isOpen(c) ? 'Attach a photo or document' : undefined}
                onUploaded={complaints.refresh}
              />
            ))}</div>
          )}
      </Async>
      <Card title="Advisories and nearby offices">
        <p className="muted">
          Not available yet. No verified advisory feed or water office list has been provided, so none is shown.
        </p>
      </Card>
    </>
  );
}
