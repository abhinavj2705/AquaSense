/** Every authorization rule lives here, as pure functions. */
import { HttpError } from '../../utils/httpError';

export const ROLES = ['SUPER_ADMIN', 'ADMIN', 'REGION_OFFICER', 'WORKER', 'CITIZEN'] as const;
export type Role = (typeof ROLES)[number];
export type AccountStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface Principal {
  uid: string;
  email: string;
  name: string;
  role: Role | null;
  status: AccountStatus;
  /** The user's region: the pipeline zones assigned to them. Ignored for SUPER_ADMIN. */
  zoneIds: string[];
}

export interface AccessChange {
  status: 'APPROVED' | 'REJECTED';
  role?: Role | undefined;
  zoneIds: string[];
}

/** Firestore `in` filters take at most 30 values. */
export const MAX_ZONES = 30;

/** Who may call what. Anything not listed for a role is refused. */
export const PERMISSIONS = {
  viewOperations: ['SUPER_ADMIN', 'ADMIN', 'REGION_OFFICER'],
  createZone: ['SUPER_ADMIN'],
  createSensor: ['SUPER_ADMIN', 'ADMIN'],
  handleAlerts: ['SUPER_ADMIN', 'ADMIN', 'REGION_OFFICER'],
  simulateReadings: ['SUPER_ADMIN', 'ADMIN'],
  manageUsers: ['SUPER_ADMIN', 'ADMIN'],
  viewAudit: ['SUPER_ADMIN'],
  reportIssue: ['CITIZEN'],
  manageComplaints: ['SUPER_ADMIN', 'ADMIN', 'REGION_OFFICER'],
  workComplaints: ['WORKER'],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export function can(principal: Principal, permission: Permission): boolean {
  return (
    principal.status === 'APPROVED' &&
    principal.role !== null &&
    (PERMISSIONS[permission] as readonly Role[]).includes(principal.role)
  );
}

export const forbidden = (message = 'You do not have permission to do this') =>
  new HttpError(403, 'FORBIDDEN', message);

export function assertZone(principal: Principal, zoneId: unknown): void {
  if (principal.role === 'SUPER_ADMIN') return;
  if (typeof zoneId !== 'string' || !principal.zoneIds.includes(zoneId)) {
    throw forbidden('This is outside your assigned region');
  }
}

/**
 * The zone restriction for a list request: null means unrestricted. Asking for
 * a zone outside the region is refused rather than silently emptied.
 */
export function zoneScope(principal: Principal, requestedZoneId: string | null): string[] | null {
  if (principal.role === 'SUPER_ADMIN') return null;
  if (requestedZoneId !== null) {
    assertZone(principal, requestedZoneId);
    return null;
  }
  return principal.zoneIds;
}

const within = (ids: string[], allowed: string[]) => ids.every((id) => allowed.includes(id));

/** Throws unless `actor` may apply `change` to `target`. */
export function assertAccessChange(actor: Principal, target: Principal, change: AccessChange): void {
  if (!can(actor, 'manageUsers')) throw forbidden();
  if (actor.uid === target.uid) throw forbidden('You cannot change your own access');
  if (target.role === 'SUPER_ADMIN') throw forbidden('A Super Admin account cannot be changed');
  if (change.role === 'SUPER_ADMIN') throw forbidden('Super Admin cannot be assigned');
  if (change.status === 'APPROVED') {
    if (!change.role) throw new HttpError(400, 'VALIDATION_ERROR', 'A role is required');
    if (change.role !== 'CITIZEN' && change.zoneIds.length === 0) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'This role needs at least one zone');
    }
  }
  if (actor.role === 'ADMIN') {
    // A rejection is final for Admins, so one cannot overturn another's decision.
    if (target.status === 'REJECTED') throw forbidden('Only a Super Admin can restore a rejected account');
    if (target.role === 'ADMIN' || change.role === 'ADMIN') {
      throw forbidden('Only a Super Admin manages Admin accounts');
    }
    if (!within(target.zoneIds, actor.zoneIds) || !within(change.zoneIds, actor.zoneIds)) {
      throw forbidden('This is outside your assigned region');
    }
  }
}
