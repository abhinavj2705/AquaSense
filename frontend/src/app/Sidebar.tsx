import type { ActiveUser } from '../features/auth/AuthGate.tsx';
import { signOut } from '../features/auth/session.ts';
import { useSimulator } from '../features/simulator/useSimulator.ts';
import { Icon } from '../shared/components/icons.tsx';
import { navGroups, PAGE_LABELS, ROLE_LABELS, type RoutePath } from '../shared/lib/access.ts';

export function Sidebar({ user, route, status, open, onNavigate }: {
  user: ActiveUser;
  route: RoutePath | null;
  status: { tone: string; text: string };
  open: boolean;
  onNavigate: () => void;
}) {
  const simulation = useSimulator();
  return (
    <aside id="sidebar" className={open ? 'open' : ''}>
      <div className="profile">
        <span className="avatar"><Icon name="drop" size={28} /></span>
        <strong>AquaSense</strong>
        <span className="who">{user.name || user.email}</span>
        <small>{ROLE_LABELS[user.role]}</small>
        <small>{user.email}</small>
      </div>
      <nav aria-label="Main">
        {navGroups(user.role).map(([group, paths]) => (
          <div key={group} className="group">
            <p>{group}</p>
            {paths.map((path) => (
              <a key={path} href={`#/${path}`} aria-current={path === route ? 'page' : undefined} onClick={onNavigate}>
                <Icon name={path} />
                {PAGE_LABELS[path]}
              </a>
            ))}
          </div>
        ))}
      </nav>
      <div className="status">
        {simulation.status !== 'stopped' && <a className="tag" href="#/simulator" onClick={onNavigate}>SIMULATED DATA {simulation.status}</a>}
        <p className={`badge ${status.tone}`}>● {status.text}</p>
        <button className="logout" onClick={() => signOut()}><Icon name="logout" size={16} /> Sign out</button>
        <small className="disclaimer">Prototype. Not an official government service.</small>
      </div>
    </aside>
  );
}
