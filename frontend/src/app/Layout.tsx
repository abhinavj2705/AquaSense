import type { ReactNode } from 'react';
import { api } from '../shared/api/index.ts';
import { useUser } from '../features/auth/AuthGate.tsx';
import { signOut } from '../features/auth/session.ts';
import { PAGE_LABELS, ROLE_LABELS, ROUTES_FOR, type RoutePath } from '../shared/lib/access.ts';
import { useApi } from '../shared/lib/useApi.ts';
import { useSimulator } from '../features/simulator/useSimulator.ts';

export function Layout({ route, children }: { route: RoutePath | null; children: ReactNode }) {
  const user = useUser();
  const health = useApi(api.ready);
  const simulation = useSimulator();
  const [tone, text] = health.error
    ? ['critical', health.error.code === 'BACKEND_UNREACHABLE' ? 'Backend unreachable' : 'Database unavailable']
    : health.data
      ? health.data.data.storage === 'in-memory'
        ? ['warning', 'Demo: simulated sensors, in memory']
        : ['good', 'Database connected']
      : ['neutral', 'Checking…'];

  return (
    <div className="shell">
      <aside>
        <div className="brand">
          <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2.5S5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5Z" fill="currentColor" />
          </svg>
          <div>
            <strong>AquaSense</strong>
            <small className="muted">Water network management</small>
          </div>
        </div>
        <nav aria-label="Main">
          {ROUTES_FOR[user.role].map((path) => (
            <a key={path} href={`#/${path}`} aria-current={path === route ? 'page' : undefined}>
              {PAGE_LABELS[path]}
            </a>
          ))}
        </nav>
        <div className="status">
          <p className="who">
            <strong>{user.name || user.email}</strong>
            <small className="muted">{ROLE_LABELS[user.role]}</small>
          </p>
          <button onClick={signOut}>Sign out</button>
          {simulation.status !== 'stopped' && <a className="tag" href="#/simulator">SIMULATED DATA {simulation.status}</a>}
          <p className={`badge ${tone}`}>● {text}</p>
          <small className="muted disclaimer">Prototype. Not an official government service.</small>
        </div>
      </aside>
      <main>{children}</main>
    </div>
  );
}
