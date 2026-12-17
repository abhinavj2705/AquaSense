import { useState } from 'react';
import { api } from '../../shared/api/index.ts';
import type { Alert, Complaint, ComplaintStatus, Reading, Sensor, User, Zone } from '../../shared/api/types.ts';
import { LineChart } from '../../shared/components/charts.tsx';
import { Icon } from '../../shared/components/icons.tsx';
import { ActivityFeed, Breakdown, Card, EmptyState, PageHeader, StatCard, Table } from '../../shared/components/ui.tsx';
import { navGroups, PAGE_LABELS, ROLE_LABELS, type Role } from '../../shared/lib/access.ts';
import { formatNumber, formatTime, REGISTRATION } from '../../shared/lib/format.ts';
import { useApi } from '../../shared/lib/useApi.ts';
import { KIND_LABELS } from '../alerts/kinds.ts';
import { isOpen, STATUS_LABELS, when } from '../complaints/parts.tsx';

interface Data {
  users: User[];
  signIns: { id: string; email: string; createdAt: string | null }[];
  zones: Zone[];
  sensors: Sensor[];
  alerts: Alert[];
  readings: Reading[];
  complaints: Complaint[];
}

export function Preview() {
  const [role, setRole] = useState<Role>('SUPER_ADMIN');
  const [uid, setUid] = useState('');
  const users = useApi(api.users);
  const signIns = useApi(api.signIns);
  const zones = useApi(() => api.zones({ limit: 100 }));
  const sensors = useApi(() => api.sensors({ limit: 100 }));
  const alerts = useApi(() => api.alerts({ limit: 100 }));
  const readings = useApi(() => api.readings({ limit: 100 }));
  const complaints = useApi(api.complaints);
  const data: Data = {
    users: users.data?.data ?? [],
    signIns: signIns.data?.data ?? [],
    zones: zones.data?.data ?? [],
    sensors: sensors.data?.data ?? [],
    alerts: alerts.data?.data ?? [],
    readings: readings.data?.data ?? [],
    complaints: complaints.data?.data ?? [],
  };
  const people = data.users.filter((u) => u.role === role && u.status === 'APPROVED');
  const person = people.find((u) => u.uid === uid) ?? people[0];

  return (
    <>
      <PageHeader title="Dashboard preview" subtitle="Read-only: what each role sees, using current records. Your own access does not change.">
        {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
          <button key={r} aria-pressed={r === role} onClick={() => { setRole(r); setUid(''); }}>{ROLE_LABELS[r]}</button>
        ))}
      </PageHeader>
      <Card title={`${ROLE_LABELS[role]} navigation`}>
        <ul className="chips">
          {navGroups(role).flatMap(([, paths]) => paths).map((p) => <li key={p}><Icon name={p} size={14} /> {PAGE_LABELS[p]}</li>)}
        </ul>
        {person ? (
          <label className="field">
            <span>Seen as</span>
            <select value={person.uid} onChange={(e) => setUid(e.target.value)}>
              {people.map((u) => <option key={u.uid} value={u.uid}>{u.name || u.email}</option>)}
            </select>
          </label>
        ) : (
          <p className="muted">{users.data ? 'No approved account has this role yet.' : 'Loading…'}</p>
        )}
      </Card>
      {person && (role === 'WORKER' || role === 'CITIZEN' ? <FieldView person={person} data={data} /> : <OperationsView person={person} role={role} data={data} />)}
    </>
  );
}

function ticketTable(title: string, rows: Complaint[]) {
  return (
    <Card title={title}>
      {rows.length === 0 ? (
        <EmptyState title="Nothing here" hint="No tickets for this person." />
      ) : (
        <Table
          rows={rows.slice(0, 10)}
          columns={[
            { header: 'Status', cell: (c) => STATUS_LABELS[c.status] },
            { header: 'Problem', cell: (c) => c.description },
            { header: 'Where', cell: (c) => `${c.location} (${c.zoneName})` },
            { header: 'Priority', cell: (c) => c.priority },
          ]}
        />
      )}
    </Card>
  );
}

function FieldView({ person, data }: { person: User; data: Data }) {
  if (person.role === 'WORKER') {
    const mine = data.complaints.filter((c) => c.workerUid === person.uid);
    const active = mine.filter((c) => isOpen(c) && c.status !== 'completed');
    return (
      <>
        <div className="grid-cards">
          <StatCard icon="complaints" label="To do" value={active.length} />
          <StatCard icon="alerts" label="High priority" value={active.filter((c) => c.priority === 'high').length} />
          <StatCard icon="check" label="Submitted or closed" value={mine.length - active.length} />
        </div>
        {ticketTable('Assigned work', active)}
        {ticketTable('Work history', mine.filter((c) => !active.includes(c)))}
      </>
    );
  }
  const mine = data.complaints.filter((c) => c.citizenUid === person.uid);
  return (
    <>
      <div className="grid-cards">
        <StatCard icon="complaints" label="Open tickets" value={mine.filter(isOpen).length} />
        <StatCard icon="check" label="Resolved" value={mine.filter((c) => c.status === 'verified').length} />
      </div>
      {ticketTable('My tickets', mine)}
    </>
  );
}

function OperationsView({ person, role, data }: { person: User; role: Role; data: Data }) {
  const within = (zoneId: string) => role === 'SUPER_ADMIN' || person.zoneIds.includes(zoneId);
  const zones = data.zones.filter((z) => within(z.id));
  const sensors = data.sensors.filter((s) => within(s.zoneId));
  const alerts = data.alerts.filter((a) => within(a.zoneId));
  const tickets = data.complaints.filter((c) => within(c.zoneId));
  const accounts = role === 'SUPER_ADMIN'
    ? data.users
    : data.users.filter((u) => u.zoneIds.some((z) => person.zoneIds.includes(z)));
  const readings = data.readings.filter((r) => within(r.zoneId));
  const series = readings.filter((r) => r.sensorId === readings[0]?.sensorId).reverse();
  const open = alerts.filter((a) => a.status !== 'resolved');
  const activity = tickets
    .flatMap((c) => c.updates.map((u, i) => ({ id: `${c.id}-${i}`, at: u.at, title: `${STATUS_LABELS[u.status]} · ${c.location}` })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 6)
    .map((i) => ({ ...i, at: when(i.at) }));
  const managesAccounts = role !== 'REGION_OFFICER';

  return (
    <>
      <div className="grid-cards">
        {managesAccounts && <StatCard icon="users" label={role === 'SUPER_ADMIN' ? 'Registered users' : 'Accounts in scope'} value={accounts.length} />}
        <StatCard icon="zones" label="Pipeline zones" value={zones.length} />
        <StatCard icon="sensors" label="Sensors" value={sensors.length} />
        <StatCard icon="alerts" warn={open.length > 0} label="Open alerts" value={open.length} />
        <StatCard icon="check" label="Resolved alerts" value={alerts.length - open.length} />
        <StatCard icon="complaints" label="Open tickets" value={tickets.filter(isOpen).length} />
      </div>
      <div className="grid-two">
        {managesAccounts && (
          <Card title="Users by role">
            <Breakdown ready rows={(Object.keys(ROLE_LABELS) as Role[]).map((r) => ({ label: ROLE_LABELS[r], value: accounts.filter((u) => u.role === r).length }))} />
          </Card>
        )}
        {role === 'SUPER_ADMIN' && (
          <Card title="Recent sign-ins">
            <ActivityFeed items={data.signIns.slice(0, 6).map((e) => ({ id: e.id, title: e.email, at: e.createdAt ? when(e.createdAt) : '—' }))} />
          </Card>
        )}
        <Card title="Ticket status">
          <Breakdown ready rows={(Object.keys(STATUS_LABELS) as ComplaintStatus[]).map((s) => ({ label: STATUS_LABELS[s], value: tickets.filter((c) => c.status === s).length }))} />
        </Card>
        <Card title="Recent ticket activity"><ActivityFeed items={activity} /></Card>
        <Card title="Alert status">
          <Breakdown ready rows={(['active', 'acknowledged', 'resolved'] as const).map((s) => ({ label: s, value: alerts.filter((a) => a.status === s).length, warn: s === 'active' }))} />
        </Card>
        <Card title="Sensor registration">
          <Breakdown ready rows={(['online', 'offline', 'maintenance'] as const).map((s) => ({ label: REGISTRATION[s], value: sensors.filter((x) => x.status === s).length }))} />
        </Card>
      </div>
      <Card title={series[0] ? `Flow (L/min) · ${series[0].deviceId}` : 'Flow and pressure'}>
        {series.length ? (
          <LineChart title="Flow rate" unit="L/min" points={series.map((r) => ({ label: formatTime(r.ingestedAt), value: r.flowRate }))} />
        ) : (
          <EmptyState title="No readings" hint="Nothing received in this area." />
        )}
      </Card>
      <Card title="Open alerts">
        {open.length === 0 ? (
          <EmptyState title="No open alerts" hint="Nothing needs attention here." />
        ) : (
          <Table
            rows={open.slice(0, 8)}
            columns={[
              { header: 'Type', cell: (a) => KIND_LABELS[a.kind] },
              { header: 'Sensor', cell: (a) => a.deviceId },
              { header: 'Status', cell: (a) => a.status },
              { header: 'Flow (L/min)', cell: (a) => formatNumber(a.observed.flowRate) },
              { header: 'Raised', cell: (a) => formatTime(a.createdAt) },
            ]}
          />
        )}
      </Card>
    </>
  );
}
