/**
 * What each role is shown. This only shapes the interface: the backend checks
 * every request again and is what actually protects the data.
 */
export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'REGION_OFFICER' | 'WORKER' | 'CITIZEN';

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN: 'Admin',
  REGION_OFFICER: 'Region Officer',
  WORKER: 'Field Worker',
  CITIZEN: 'Citizen',
};

export const PAGE_LABELS = {
  dashboard: 'Dashboard',
  home: 'Home',
  map: 'Live map',
  zones: 'Zones',
  sensors: 'Sensors',
  alerts: 'Alerts',
  complaints: 'Tickets',
  analytics: 'Analytics',
  simulator: 'Simulator',
  users: 'Users',
  audit: 'Audit log',
  preview: 'Dashboard preview',
} as const;
export type RoutePath = keyof typeof PAGE_LABELS;

const OPERATIONS: RoutePath[] = ['dashboard', 'map', 'zones', 'sensors', 'alerts', 'complaints', 'analytics'];

/** The first entry is where the role lands. */
export const ROUTES_FOR: Record<Role, readonly RoutePath[]> = {
  SUPER_ADMIN: [...OPERATIONS, 'simulator', 'users', 'audit', 'preview'],
  ADMIN: [...OPERATIONS, 'simulator', 'users'],
  REGION_OFFICER: OPERATIONS,
  WORKER: ['home'],
  CITIZEN: ['home'],
};

const GROUPS: [string, RoutePath[]][] = [
  ['Command Centre', ['dashboard', 'home']],
  ['City Infrastructure', ['map', 'zones', 'sensors']],
  ['Water Intelligence', ['alerts', 'analytics', 'simulator']],
  ['Field Operations', ['complaints']],
  ['Administration', ['users', 'audit', 'preview']],
];

/** The role's own pages, under the headings the sidebar shows. */
export const navGroups = (role: Role) =>
  GROUPS.map(([name, paths]) => [name, paths.filter((p) => ROUTES_FOR[role].includes(p))] as const)
    .filter(([, paths]) => paths.length > 0);

export const canCreateZone = (role: Role) => role === 'SUPER_ADMIN';
export const canCreateSensor = (role: Role) => role === 'SUPER_ADMIN' || role === 'ADMIN';

/** Roles the signed-in person may give someone else. */
export const assignableRoles = (role: Role): Role[] =>
  role === 'SUPER_ADMIN'
    ? ['CITIZEN', 'WORKER', 'REGION_OFFICER', 'ADMIN']
    : role === 'ADMIN'
      ? ['CITIZEN', 'WORKER', 'REGION_OFFICER']
      : [];

/** The requested page if the role has it; `null` if it belongs to other roles. */
export function resolveRoute(role: Role, requested: string | undefined): RoutePath | null {
  if (!requested) return ROUTES_FOR[role][0]!;
  if (!(requested in PAGE_LABELS)) return ROUTES_FOR[role][0]!;
  return ROUTES_FOR[role].includes(requested as RoutePath) ? (requested as RoutePath) : null;
}
