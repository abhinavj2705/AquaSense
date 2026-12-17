import { KIND_LABELS } from '../features/alerts/kinds.ts';
import { api } from '../shared/api/index.ts';
import type { Alert, User } from '../shared/api/types.ts';
import { Icon } from '../shared/components/icons.tsx';
import { ROUTES_FOR, type Role } from '../shared/lib/access.ts';
import { formatAge } from '../shared/lib/format.ts';
import { useApi } from '../shared/lib/useApi.ts';
import { STATUS_LABELS } from '../features/complaints/parts.tsx';
import { Popover } from './Popover.tsx';

interface Notice { id: string; title: string; detail: string; href: string; urgent?: boolean }

const none = <T,>() => Promise.resolve({ data: [] as T[] });

/** Built from what this role can already read; nothing is stored or invented. */
export function Notifications({ role }: { role: Role }) {
  const pages = ROUTES_FOR[role];
  const alerts = useApi(pages.includes('alerts') ? () => api.alerts({ limit: 20 }) : () => none<Alert>());
  const users = useApi(pages.includes('users') ? api.users : () => none<User>());
  const complaints = useApi(api.complaints);
  const work = pages.includes('complaints') ? '#/complaints' : '#/home';

  const notices: Notice[] = [
    ...(alerts.data?.data ?? []).filter((a) => a.status === 'active').map((a) => ({
      id: a.id, title: `${KIND_LABELS[a.kind]} alert`, detail: `${a.deviceId} · ${formatAge(a.createdAt)}`,
      href: `#/alerts/${a.id}`, urgent: true,
    })),
    ...(users.data?.data ?? []).filter((u) => u.status === 'PENDING').map((u) => ({
      id: u.uid, title: 'Account waiting for approval', detail: u.name || u.email, href: '#/users',
    })),
    ...(complaints.data?.data ?? [])
      .filter((c) =>
        role === 'CITIZEN' ? c.status !== 'submitted'
          : role === 'WORKER' ? c.status === 'assigned'
            : c.status === 'submitted' || c.status === 'completed')
      .map((c) => ({
        id: c.id, title: `${STATUS_LABELS[c.status]} · ${c.zoneName}`, detail: c.location, href: work,
      })),
  ];
  const failed = alerts.error || users.error || complaints.error;

  return (
    <Popover label={`Notifications (${notices.length})`} button={<><Icon name="bell" />{notices.length > 0 && <i className="dot" />}</>}>
      <strong>Notifications</strong>
      {failed && <p className="muted">Some updates could not be loaded.</p>}
      {notices.length === 0 && !failed && <p className="muted">Nothing needs your attention.</p>}
      {notices.slice(0, 6).map((n) => (
        <a key={n.id} className={`result${n.urgent ? ' urgent' : ''}`} href={n.href}>
          <span>{n.title}</span>
          <small>{n.detail}</small>
        </a>
      ))}
    </Popover>
  );
}
