import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../shared/api/index.ts';
import { useUser } from '../features/auth/AuthGate.tsx';
import { Icon } from '../shared/components/icons.tsx';
import { navGroups, type RoutePath } from '../shared/lib/access.ts';
import { useApi } from '../shared/lib/useApi.ts';
import { Notifications } from './Notifications.tsx';
import { Search } from './Search.tsx';
import { Sidebar } from './Sidebar.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';

export function Layout({ route, children }: { route: RoutePath | null; children: ReactNode }) {
  const user = useUser();
  const health = useApi(api.ready);
  const [open, setOpen] = useState(false);
  const status = health.error
    ? { tone: 'critical', text: health.error.code === 'BACKEND_UNREACHABLE' ? 'Backend unreachable' : 'Database unavailable' }
    : health.data
      ? health.data.data.storage === 'in-memory'
        ? user.role === 'SUPER_ADMIN'
          ? { tone: 'neutral', text: 'Local storage' }
          : { tone: 'warning', text: 'Demo: simulated sensors, in memory' }
        : { tone: 'good', text: 'Database connected' }
      : { tone: 'neutral', text: 'Checking…' };
  const section = navGroups(user.role).find(([, paths]) => route && paths.includes(route))?.[0];

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [open]);

  return (
    <div className="shell">
      <Sidebar user={user} route={route} status={status} open={open} onNavigate={() => setOpen(false)} />
      {open && <div className="backdrop" onClick={() => setOpen(false)} />}
      <div className="workspace">
        <div className="topbar">
          <button className="round menu-button" aria-label="Menu" aria-expanded={open} aria-controls="sidebar" onClick={() => setOpen(true)}>
            <Icon name="menu" />
          </button>
          <span className="section">{section ?? 'AquaSense'}</span>
          <div className="controls">
            <Search role={user.role} />
            <ThemeToggle />
            <Notifications role={user.role} />
          </div>
        </div>
        <main>{children}</main>
      </div>
    </div>
  );
}
