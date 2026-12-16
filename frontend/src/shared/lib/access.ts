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
  zones: 'Zones',
  sensors: 'Sensors',
  alerts: 'Alerts',
  complaints: 'Complaints',
  analytics: 'Analytics',
  simulator: 'Simulator',
  users: 'Users',
  audit: 'Audit log',
} as const;
export type RoutePath = keyof typeof PAGE_LABELS;

const OPERATIONS: RoutePath[] = ['dashboard', 'zones', 'sensors', 'alerts', 'complaints', 'analytics'];

/** The first entry is where the role lands. */
export const ROUTES_FOR: Record<Role, readonly RoutePath[]> = {
  SUPER_ADMIN: [...OPERATIONS, 'simulator', 'users', 'audit'],
  ADMIN: [...OPERATIONS, 'simulator', 'users'],
  REGION_OFFICER: OPERATIONS,
  WORKER: ['home'],
  CITIZEN: ['home'],
};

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
