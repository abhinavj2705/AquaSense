import { useSyncExternalStore } from 'react';
import { Layout, ROUTES, type RoutePath } from './components/Layout.tsx';
import { hashStore } from './lib/hash.ts';
import { Alerts } from './pages/Alerts.tsx';
import { Analytics } from './pages/Analytics.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Sensors } from './pages/Sensors.tsx';
import { Simulator } from './pages/Simulator.tsx';
import { Zones } from './pages/Zones.tsx';

const PAGES: Record<RoutePath, () => React.JSX.Element> = {
  dashboard: Dashboard,
  zones: Zones,
  sensors: Sensors,
  alerts: Alerts,
  analytics: Analytics,
  simulator: Simulator,
};

export function App() {
  const hash = useSyncExternalStore(hashStore.subscribe, hashStore.get);
  const route = ROUTES.find((r) => hash.split('/')[1] === r.path)?.path ?? 'dashboard';
  const Page = PAGES[route];
  return (
    <Layout route={route}>
      <Page />
    </Layout>
  );
}
