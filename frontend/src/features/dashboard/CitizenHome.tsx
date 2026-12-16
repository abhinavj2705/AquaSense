import { useUser } from '../auth/AuthGate.tsx';
import { api } from '../../shared/api/index.ts';
import type { Complaint } from '../../shared/api/types.ts';
import { CreateForm, Field } from '../../shared/components/CreateForm.tsx';
import { Async, Card, EmptyState, PageHeader, StatCard } from '../../shared/components/ui.tsx';
import { useApi } from '../../shared/lib/useApi.ts';
import { ComplaintCard, isOpen } from '../complaints/parts.tsx';

export function CitizenHome() {
  const { name } = useUser();
  const complaints = useApi(api.complaints);
  const areas = useApi(api.areas);
  const options = areas.data?.data ?? [];

  return (
    <>
      <PageHeader title="Citizen services" subtitle={`Welcome, ${name}. Report a water problem and follow its progress.`}>
        <button onClick={() => { complaints.refresh(); areas.refresh(); }}>Refresh</button>
      </PageHeader>
      <div className="grid-cards">
        <StatCard icon="complaints" label="Open complaints" value={complaints.data?.data.filter(isOpen).length ?? '…'} />
        <StatCard icon="check" label="Resolved" value={complaints.data?.data.filter((c) => c.status === 'verified').length ?? '…'} />
      </div>
      <CreateForm
        title="Report a water issue"
        submitLabel="Submit complaint"
        onCreate={async (v) => {
          await api.createComplaint({
            category: v.category as Complaint['category'],
            description: v.description!,
            location: v.location!,
            zoneId: v.zoneId!,
          });
          complaints.refresh();
          return 'Complaint submitted. You can follow it below.';
        }}
      >
        <Field label="Type of problem">
          <select name="category" defaultValue="leak">
            <option value="leak">Leakage</option><option value="supply">No or low supply</option>
            <option value="quality">Water quality</option><option value="other">Other</option>
          </select>
        </Field>
        <Field label="Area">
          <select name="zoneId" required defaultValue="">
            <option value="" disabled>{areas.error ? 'Areas could not be loaded' : 'Choose your area'}</option>
            {options.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
        <Field label="Location or landmark"><input name="location" required minLength={3} maxLength={200} /></Field>
        <Field label="What is happening (at least 10 characters)"><input name="description" required minLength={10} maxLength={1000} /></Field>
      </CreateForm>
      <h2>My complaints</h2>
      <Async result={complaints}>
        {({ data }) =>
          data.length === 0 ? (
            <Card><EmptyState title="No complaints yet" hint="Reports you submit appear here with their status." /></Card>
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
