import { api } from '../../shared/api/index.ts';
import { ActivityFeed, Async, Breakdown, Card, EmptyState, StatCard, Table } from '../../shared/components/ui.tsx';
import { ROLE_LABELS, type Role } from '../../shared/lib/access.ts';
import { useApi, type Loaded } from '../../shared/lib/useApi.ts';
import { isOpen, STATUS_LABELS, when } from '../complaints/parts.tsx';
import type { ComplaintStatus } from '../../shared/api/types.ts';

/** A number, or why there is none. A full first page is shown as "100+". */
function count<T>(result: Loaded<{ data: T[] }>, keep: (item: T) => boolean = () => true) {
  if (!result.data) return result.error ? 'Unavailable' : '…';
  const matched = result.data.data.filter(keep).length;
  return result.data.data.length >= 100 ? `${matched}+` : matched;
}

function ComplaintStats({ zoneId }: { zoneId: string }) {
  const all = useApi(api.complaints);
  const complaints = { ...all, data: all.data && { data: all.data.data.filter((c) => !zoneId || c.zoneId === zoneId) } };
  const rows = complaints.data?.data ?? [];
  const activity = rows
    .flatMap((c) => c.updates.map((u, i) => ({ id: `${c.id}-${i}`, at: u.at, title: `${STATUS_LABELS[u.status]} · ${c.location} (${c.zoneName})` })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 5)
    .map((i) => ({ ...i, at: when(i.at) }));
  return (
    <>
    <div className="grid-cards">
      <StatCard icon="complaints" label="Open complaints" value={count(complaints, isOpen)} />
      <StatCard icon="complaints" label="Awaiting a worker" value={count(complaints, (c) => c.status === 'submitted')} />
      <StatCard icon="complaints" label="Work under way" value={count(complaints, (c) => ['assigned', 'accepted', 'in_progress'].includes(c.status))} />
      <StatCard icon="complaints" label="Awaiting verification" value={count(complaints, (c) => c.status === 'completed')} hint="See the Complaints page" />
    </div>
    <div className="grid-two">
      <Card title="Complaint status">
        <Breakdown ready={!!complaints.data} rows={(Object.keys(STATUS_LABELS) as ComplaintStatus[]).map((s) => ({ label: STATUS_LABELS[s], value: rows.filter((c) => c.status === s).length }))} />
      </Card>
      <Card title="Recent complaint activity">
        <ActivityFeed items={activity} />
      </Card>
    </div>
    </>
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
        <StatCard label="Registered users" icon="users" value={count(users)} />
        <StatCard label="Pending approval" icon="bell" warn={typeof pending === 'number' && pending > 0} value={pending} />
        <StatCard label="Rejected" icon="users" value={count(users, (u) => u.status === 'REJECTED')} />
      </div>
      <Card title="Users by role">
        <Breakdown ready={!!users.data} rows={(Object.keys(ROLE_LABELS) as Role[]).map((role) => ({ label: ROLE_LABELS[role], value: users.data?.data.filter((u) => u.role === role).length ?? 0 }))} />
        <p className="muted">Sign-in activity is not recorded by the server.</p>
      </Card>
    </>
  );
}

/** Coverage and open work for every zone. */
function Regions() {
  const zones = useApi(() => api.zones({ limit: 100 }));
  const sensors = useApi(() => api.sensors({ limit: 100 }));
  const alerts = useApi(() => api.alerts({ limit: 100 }));
  const users = useApi(api.users);
  const complaints = useApi(api.complaints);
  // shortcut: counted from the latest pages; ask the server for totals past 100 records.
  const staff = (role: Role, zoneId: string) =>
    count(users, (u) => u.role === role && u.status === 'APPROVED' && u.zoneIds.includes(zoneId));
  return (
    <Card title="Regions and zones">
      <Async result={zones}>
        {({ data }) =>
          data.length === 0 ? (
            <EmptyState title="No zones yet" hint="Add one on the Zones page." />
          ) : (
            <Table
              rows={data}
              columns={[
                { header: 'Zone', cell: (z) => z.name },
                { header: 'Officers', cell: (z) => staff('REGION_OFFICER', z.id) },
                { header: 'Workers', cell: (z) => staff('WORKER', z.id) },
                { header: 'Sensors', cell: (z) => count(sensors, (s) => s.zoneId === z.id) },
                { header: 'Open alerts', cell: (z) => count(alerts, (a) => a.zoneId === z.id && a.status !== 'resolved') },
                { header: 'Open complaints', cell: (z) => count(complaints, (c) => c.zoneId === z.id && isOpen(c)) },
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
          <AccountStats />
        </>
      )}
      <h2>Complaints and repairs</h2>
      <ComplaintStats zoneId={zoneId} />
      {role === 'SUPER_ADMIN' && <Regions />}
      <h2>Network monitoring</h2>
    </>
  );
}
