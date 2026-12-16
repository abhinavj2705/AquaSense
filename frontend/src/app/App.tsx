import { useEffect, useSyncExternalStore } from 'react';
import { AuthPage } from '../features/public/AuthPage.tsx';
import { Landing } from '../features/public/Landing.tsx';
import { Privacy, Terms } from '../features/public/Legal.tsx';
import { PublicShell } from '../features/public/PublicShell.tsx';
import { AuthGate, useUser } from '../features/auth/AuthGate.tsx';
import { Layout } from './Layout.tsx';
import { Card, EmptyState, PageHeader } from '../shared/components/ui.tsx';
import { resolveRoute, type RoutePath } from '../shared/lib/access.ts';
import { hashStore } from '../shared/lib/hash.ts';
import { Alerts } from '../features/alerts/Alerts.tsx';
import { Analytics } from '../features/analytics/Analytics.tsx';
import { Audit } from '../features/users/Audit.tsx';
import { Dashboard } from '../features/dashboard/Dashboard.tsx';
import { CitizenHome } from '../features/dashboard/CitizenHome.tsx';
import { WorkerHome } from '../features/dashboard/WorkerHome.tsx';
import { Complaints } from '../features/complaints/Complaints.tsx';
import { Sensors } from '../features/network/Sensors.tsx';
import { Simulator } from '../features/simulator/Simulator.tsx';
import { LiveMap } from '../features/map/LiveMap.tsx';
import { Preview } from '../features/preview/Preview.tsx';
import { Users } from '../features/users/Users.tsx';
import { Zones } from '../features/network/Zones.tsx';

const PAGES: Record<RoutePath, () => React.JSX.Element> = {
  dashboard: Dashboard,
  home: Home,
  map: LiveMap,
  complaints: Complaints,
  zones: Zones,
  sensors: Sensors,
  alerts: Alerts,
  analytics: Analytics,
  simulator: Simulator,
  users: Users,
  audit: Audit,
  preview: Preview,
};

function Home() {
  return useUser().role === 'WORKER' ? <WorkerHome /> : <CitizenHome />;
}

function Unauthorized() {
  return (
    <>
      <PageHeader title="Not authorised" subtitle="This page is not part of your role" />
      <Card><EmptyState title="You do not have access" hint="Choose a page from the menu." /></Card>
    </>
  );
}

function Routed() {
  const hash = useSyncExternalStore(hashStore.subscribe, hashStore.get);
  const route = resolveRoute(useUser().role, hash.split('/')[1]);
  const Page = route ? PAGES[route] : Unauthorized;
  return (
    <Layout route={route}>
      <Page />
    </Layout>
  );
}

/** Pages anyone may open. Every other address goes through the sign-in gate. */
const PUBLIC: Record<string, () => React.JSX.Element> = {
  '': Landing,
  signin: () => <AuthPage key="signin" mode="signin" />,
  register: () => <AuthPage key="register" mode="register" />,
  terms: Terms,
  privacy: Privacy,
};

export function App() {
  const hash = useSyncExternalStore(hashStore.subscribe, hashStore.get);
  const name = hash.split('/')[1] ?? '';
  const Public = Object.hasOwn(PUBLIC, name) ? PUBLIC[name] : undefined;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [Public]);
  if (Public) {
    return (
      <PublicShell>
        <Public />
      </PublicShell>
    );
  }
  return (
    <AuthGate>
      <Routed />
    </AuthGate>
  );
}
