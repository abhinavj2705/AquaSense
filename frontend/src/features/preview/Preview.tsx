import { useState } from 'react';
import { Icon } from '../../shared/components/icons.tsx';
import { Card, EmptyState, PageHeader, StatCard } from '../../shared/components/ui.tsx';
import { navGroups, PAGE_LABELS, ROLE_LABELS, type Role } from '../../shared/lib/access.ts';

/** The panels each role's dashboard is made of. Layout only: no data is loaded. */
const LAYOUTS: Record<Role, { cards: string[]; panels: string[] }> = {
  SUPER_ADMIN: {
    cards: ['Registered users', 'Pending approval', 'Pipeline zones', 'Sensors', 'Open alerts', 'Resolved alerts'],
    panels: ['Users by role', 'Recent sign-ins', 'Ticket status', 'Recent ticket activity', 'Regions and zones', 'Flow and pressure', 'Alert status', 'Sensor registration'],
  },
  ADMIN: {
    cards: ['Accounts in scope', 'Pending approval', 'Pipeline zones', 'Sensors', 'Open alerts', 'Resolved alerts'],
    panels: ['Users by role', 'Ticket status', 'Recent ticket activity', 'Flow and pressure', 'Alert status', 'Sensor registration'],
  },
  REGION_OFFICER: {
    cards: ['Pipeline zones', 'Sensors', 'Open alerts', 'Resolved alerts'],
    panels: ['Ticket status', 'Recent ticket activity', 'Flow and pressure', 'Alert status', 'Sensor registration'],
  },
  WORKER: { cards: ['To do', 'High priority', 'Submitted or closed'], panels: ['Assigned work', 'Work history'] },
  CITIZEN: { cards: ['Open tickets', 'Resolved'], panels: ['Raise a ticket', 'My tickets', 'Advisories and nearby offices'] },
};

export function Preview() {
  const [role, setRole] = useState<Role>('SUPER_ADMIN');
  const layout = LAYOUTS[role];
  return (
    <>
      <PageHeader title="Dashboard preview" subtitle="Read-only layout of each role. Your own access does not change.">
        {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
          <button key={r} aria-pressed={r === role} onClick={() => setRole(r)}>{ROLE_LABELS[r]}</button>
        ))}
      </PageHeader>
      <Card title={`${ROLE_LABELS[role]} navigation`}>
        <ul className="chips">
          {navGroups(role).flatMap(([, paths]) => paths).map((p) => <li key={p}><Icon name={p} size={14} /> {PAGE_LABELS[p]}</li>)}
        </ul>
      </Card>
      <div className="grid-cards">{layout.cards.map((c) => <StatCard key={c} label={c} value="—" />)}</div>
      <div className="grid-two">
        {layout.panels.map((p) => (
          <Card key={p} title={p}><EmptyState title="Preview" hint="No data is loaded here." /></Card>
        ))}
      </div>
    </>
  );
}
