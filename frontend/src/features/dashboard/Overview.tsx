import { api } from '../../shared/api/index.ts';
import { StatCard } from '../../shared/components/ui.tsx';
import { ROLE_LABELS, type Role } from '../../shared/lib/access.ts';
import { useApi, type Loaded } from '../../shared/lib/useApi.ts';
import { isOpen } from '../complaints/parts.tsx';

/** A number, or why there is none. A full first page is shown as "100+". */
function count<T>(result: Loaded<{ data: T[] }>, keep: (item: T) => boolean = () => true) {
  if (!result.data) return result.error ? 'Unavailable' : '…';
  const matched = result.data.data.filter(keep).length;
  return result.data.data.length >= 100 ? `${matched}+` : matched;
}

function ComplaintStats() {
  const complaints = useApi(api.complaints);
  return (
    <div className="grid-cards">
      <StatCard label="Open complaints" value={count(complaints, isOpen)} />
      <StatCard label="Awaiting a worker" value={count(complaints, (c) => c.status === 'submitted')} />
      <StatCard label="Work under way" value={count(complaints, (c) => ['assigned', 'accepted', 'in_progress'].includes(c.status))} />
      <StatCard label="Awaiting verification" value={count(complaints, (c) => c.status === 'completed')} hint="See the Complaints page" />
    </div>
  );
}

/** Only roles that manage accounts may load the user list. */
function AccountStats() {
  const users = useApi(api.users);
  const pending = count(users, (u) => u.status === 'PENDING');
  return (
    <>
      {typeof pending === 'number' && pending > 0 && (
        <p className="banner">{pending} account{pending === 1 ? '' : 's'} waiting for approval. <a href="#/users">Review</a></p>
      )}
      <div className="grid-cards">
        {(Object.keys(ROLE_LABELS) as Role[])
          .filter((role) => users.data?.data.some((u) => u.role === role))
          .map((role) => <StatCard key={role} label={ROLE_LABELS[role]} value={count(users, (u) => u.role === role)} />)}
        <StatCard label="Pending approval" value={pending} />
        <StatCard label="Rejected" value={count(users, (u) => u.status === 'REJECTED')} />
      </div>
    </>
  );
}

export function Overview({ role }: { role: Role }) {
  return (
    <>
      {(role === 'SUPER_ADMIN' || role === 'ADMIN') && (
        <>
          <h2>{role === 'ADMIN' ? 'Accounts and staff in your region' : 'Accounts'}</h2>
          <AccountStats />
        </>
      )}
      <h2>Complaints and repairs</h2>
      <ComplaintStats />
      <h2>Network monitoring</h2>
    </>
  );
}
