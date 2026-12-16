import { useSyncExternalStore } from 'react';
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
import { Users } from '../features/users/Users.tsx';
import { Zones } from '../features/network/Zones.tsx';

const PAGES: Record<RoutePath, () => React.JSX.Element> = {
  dashboard: Dashboard,
  home: Home,
  complaints: Complaints,
  zones: Zones,
  sensors: Sensors,
  alerts: Alerts,
  analytics: Analytics,
  simulator: Simulator,
  users: Users,
  audit: Audit,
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

export function App() {
  return (
    <AuthGate>
      <Routed />
    </AuthGate>
  );
}
