import { api } from '../../shared/api/index.ts';
import type { Complaint } from '../../shared/api/types.ts';
import { CreateForm, Field } from '../../shared/components/CreateForm.tsx';
import { useApi } from '../../shared/lib/useApi.ts';

/** Any approved person can raise a ticket. It joins the same queue as citizen reports. */
export function RaiseTicket({ onRaised }: { onRaised?: () => void }) {
  const areas = useApi(api.areas);
  const options = areas.data?.data ?? [];

  return (
    <CreateForm
      title="Raise a ticket"
      submitLabel="Raise ticket"
      onCreate={async (v) => {
        await api.createComplaint({
          category: v.category as Complaint['category'],
          description: v.description!,
          location: v.location!,
          zoneId: v.zoneId!,
        });
        onRaised?.();
        return 'Ticket raised.';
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
          <option value="" disabled>
            {areas.error ? 'Areas could not be loaded' : areas.data && !options.length ? 'No areas yet: a Super Admin adds them under Zones' : 'Choose an area'}
          </option>
          {options.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </Field>
      <Field label="Location or landmark"><input name="location" required minLength={3} maxLength={200} /></Field>
      <Field label="What is happening (at least 10 characters)"><input name="description" required minLength={10} maxLength={1000} /></Field>
    </CreateForm>
  );
}
