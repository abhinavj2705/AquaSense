import { api } from '../../shared/api/index.ts';
import { ActivityFeed, Async, Breakdown, Card, EmptyState, StatCard, Table } from '../../shared/components/ui.tsx';
import { ROLE_LABELS, type Role } from '../../shared/lib/access.ts';
import { useApi, type Loaded } from '../../shared/lib/useApi.ts';
import { isOpen, STATUS_LABELS, when } from '../complaints/parts.tsx';
import type { ComplaintStatus, User } from '../../shared/api/types.ts';
import { accountsIn, inZone } from '../../shared/lib/zone.ts';

/** A number, or why there is none. A full page (of `cap`) is shown as "N+". */
function count<T>(result: Loaded<{ data: T[] }>, keep: (item: T) => boolean = () => true, cap = 500) {
  if (!result.data) return result.error ? 'Unavailable' : '…';
  const matched = result.data.data.filter(keep).length;
  return result.data.data.length >= cap ? `${matched}+` : matched;
}

function ComplaintStats({ zoneId }: { zoneId: string }) {
  const all = useApi(api.complaints);
  const complaints = { ...all, data: all.data && { data: all.data.data.filter((c) => inZone(zoneId, c)) } };
  const rows = complaints.data?.data ?? [];
  const activity = rows
    .flatMap((c) => c.updates.map((u, i) => ({ id: `${c.id}-${i}`, at: u.at, title: `${STATUS_LABELS[u.status]} · ${c.location} (${c.zoneName})` })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 5)
    .map((i) => ({ ...i, at: when(i.at) }));
  return (
    <>
    <div className="grid-cards">
      <StatCard href="#/complaints" icon="complaints" label="Open tickets" value={count(complaints, isOpen)} />
      <StatCard href="#/complaints" icon="complaints" label="Awaiting a worker" value={count(complaints, (c) => c.status === 'submitted')} />
      <StatCard href="#/complaints" icon="complaints" label="Work under way" value={count(complaints, (c) => ['assigned', 'accepted', 'in_progress'].includes(c.status))} />
      <StatCard href="#/complaints" icon="complaints" label="Awaiting verification" value={count(complaints, (c) => c.status === 'completed')} hint="See the Tickets page" />
    </div>
    <div className="grid-two">
      <Card title="Ticket status">
        <Breakdown ready={!!complaints.data} rows={(Object.keys(STATUS_LABELS) as ComplaintStatus[]).map((s) => ({ label: STATUS_LABELS[s], value: rows.filter((c) => c.status === s).length }))} />
      </Card>
      <Card title="Recent ticket activity">
        <ActivityFeed items={activity} />
      </Card>
    </div>
    </>
  );
}

/** Only roles that manage accounts may load the user list. */
function AccountStats({ zoneId, role }: { zoneId: string; role: Role }) {
  const all = useApi(api.users);
  // Every number below comes from the same, already filtered, list.
  const users = { ...all, data: all.data && { data: accountsIn(zoneId, all.data.data) } };
  const pending = count(users, (u) => u.status === 'PENDING');
  // Citizens, Super Admins and applicants are not assigned to zones.
  const roles = (Object.keys(ROLE_LABELS) as Role[])
    .filter((r) => !zoneId || (r !== 'SUPER_ADMIN' && r !== 'CITIZEN'));
  return (
    <>
      {!zoneId && typeof pending === 'number' && pending > 0 && (
        <p className="banner">{pending} account{pending === 1 ? '' : 's'} waiting for approval. <a href="#/users">Review</a></p>
      )}
      <div className="grid-cards">
        <StatCard href="#/users" label={zoneId ? 'Staff assigned to this zone' : 'Registered users'} icon="users" value={count(users)} />
        {!zoneId && (
          <>
            <StatCard href="#/users" label="Pending approval" icon="bell" warn={typeof pending === 'number' && pending > 0} value={pending} />
            <StatCard href="#/users" label="Rejected" icon="users" value={count(users, (u) => u.status === 'REJECTED')} />
          </>
        )}
      </div>
      {zoneId && <p className="muted">Pending and rejected accounts and citizens are not tied to a zone, so they are not shown.</p>}
      <div className="grid-two">
        <Card title={zoneId ? 'Staff by role' : 'Users by role'}>
          <Breakdown ready={!!users.data} rows={roles.map((r) => ({ label: ROLE_LABELS[r], value: users.data?.data.filter((u) => u.role === r).length ?? 0 }))} />
        </Card>
        {role === 'SUPER_ADMIN' && <SignIns users={users.data?.data} zoneId={zoneId} />}
      </div>
    </>
  );
}

function SignIns({ users, zoneId }: { users: User[] | undefined; zoneId: string }) {
  const signIns = useApi(api.signIns);
  const shown = new Set(users?.map((u) => u.uid));
  return (
    <Card title="Recent sign-ins">
      <Async result={signIns}>
        {({ data }) => (
          <ActivityFeed items={data
            .filter((e) => !zoneId || shown.has(e.uid))
            .slice(0, 6)
            .map((e) => ({ id: e.id, title: e.email, at: e.createdAt ? when(e.createdAt) : '—' }))} />
        )}
      </Async>
    </Card>
  );
}

/** Coverage and open work for every zone, or for the selected one. */
function Regions({ zoneId }: { zoneId: string }) {
  const zones = useApi(() => api.zones({ limit: 100 }));
  const sensors = useApi(() => api.sensors({ zoneId, limit: 100 }), zoneId);
  const alerts = useApi(() => api.alerts({ zoneId, limit: 100 }), zoneId);
  const users = useApi(api.users);
  const complaints = useApi(api.complaints);
  // shortcut: counted from the latest pages; ask the server for totals past 100 records.
  const staff = (role: Role, id: string) =>
    count(users, (u) => u.role === role && u.status === 'APPROVED' && u.zoneIds.includes(id));
  return (
    <Card title="Regions and zones">
      <Async result={zones}>
        {({ data }) =>
          data.length === 0 ? (
            <EmptyState title="No zones yet" hint="Add one on the Zones page." />
          ) : (
            <Table
              rows={data.filter((z) => !zoneId || z.id === zoneId)}
              columns={[
                { header: 'Zone', cell: (z) => z.name },
                { header: 'Officers', cell: (z) => staff('REGION_OFFICER', z.id) },
                { header: 'Workers', cell: (z) => staff('WORKER', z.id) },
                { header: 'Sensors', cell: (z) => count(sensors, (s) => s.zoneId === z.id, 100) },
                { header: 'Open alerts', cell: (z) => count(alerts, (a) => a.zoneId === z.id && a.status !== 'resolved', 100) },
                { header: 'Open tickets', cell: (z) => count(complaints, (c) => c.zoneId === z.id && isOpen(c)) },
              ]}
            />
          )
        }
      </Async>
    </Card>
  );
}

export function Overview({ role, zoneId }: { role: Role; zoneId: string }) {
  return (
    <>
      {(role === 'SUPER_ADMIN' || role === 'ADMIN') && (
        <>
          <h2>{role === 'ADMIN' ? 'Accounts and staff in your region' : 'Accounts'}</h2>
          <AccountStats zoneId={zoneId} role={role} />
        </>
      )}
      <h2>Complaints and repairs</h2>
      <ComplaintStats zoneId={zoneId} />
      {role === 'SUPER_ADMIN' && <Regions zoneId={zoneId} />}
      <h2>Network monitoring</h2>
    </>
  );
}
