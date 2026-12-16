import type { ReactNode } from 'react';
import { api } from '../api/index.ts';
import { useApi } from '../lib/useApi.ts';
import { useSimulator } from '../lib/useSimulator.ts';

export const ROUTES = [
  { path: 'dashboard', label: 'Dashboard' },
  { path: 'zones', label: 'Zones' },
  { path: 'sensors', label: 'Sensors' },
  { path: 'alerts', label: 'Alerts' },
  { path: 'analytics', label: 'Analytics' },
  { path: 'simulator', label: 'Simulator' },
] as const;

export type RoutePath = (typeof ROUTES)[number]['path'];

export function Layout({ route, children }: { route: RoutePath; children: ReactNode }) {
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
            <strong>AquaGuard AI</strong>
            <small className="muted">Network monitoring</small>
          </div>
        </div>
        <nav aria-label="Main">
          {ROUTES.map((r) => (
            <a key={r.path} href={`#/${r.path}`} aria-current={r.path === route ? 'page' : undefined}>
              {r.label}
            </a>
          ))}
        </nav>
        <div className="status">
          {simulation.status !== 'stopped' && <a className="tag" href="#/simulator">SIMULATED DATA {simulation.status}</a>}
          <p className={`badge ${tone}`}>● {text}</p>
        </div>
      </aside>
      <main>{children}</main>
    </div>
  );
}
