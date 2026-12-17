/**
 * Holding-tank and blockage rules. Pure functions, separate from leak detection.
 * Nothing is judged for a sensor without a configured tank.
 */
import type { TankAssessment, TankConfig, TankSeverity } from '../../types/domain';

/** A condition must hold for this many readings in a row before it counts. */
export const TANK_STREAK = 3;
/** Downstream flow below this share of inflow counts as restricted. */
export const RESTRICTED_RATIO = 0.6;
/** Level increase, in percentage points over the streak, that counts as rising. */
export const RISING_POINTS = 2;

export const SEVERITY_ORDER: TankSeverity[] = ['normal', 'warning', 'critical', 'emergency'];
const rank = (s: TankSeverity) => SEVERITY_ORDER.indexOf(s);

export interface TankSample {
  flowRate: number;
  tankLevelPct: number | null;
  downstreamFlowRate: number | null;
}

function levelSeverity(level: number, tank: TankConfig): TankSeverity {
  if (level >= tank.emergencyPct) return 'emergency';
  if (level >= tank.criticalPct) return 'critical';
  return level >= tank.warningPct ? 'warning' : 'normal';
}

const restricted = (s: TankSample) =>
  s.downstreamFlowRate !== null && s.flowRate > 0 && s.downstreamFlowRate < s.flowRate * RESTRICTED_RATIO;

/** `samples` is newest first and includes the current reading. */
export function assessTank(samples: readonly TankSample[], tank: TankConfig): TankAssessment {
  const calm: TankAssessment = { severity: 'normal', reasons: [] };
  const recent = samples.slice(0, TANK_STREAK);
  if (recent.length < TANK_STREAK) return calm;

  const levels = recent.map((s) => s.tankLevelPct);
  const known = levels.every((l): l is number => l !== null);
  // The mildest of the streak: a single spike never raises the severity.
  let severity: TankSeverity = known
    ? (levels as number[]).map((l) => levelSeverity(l, tank)).sort((a, b) => rank(a) - rank(b))[0]!
    : 'normal';
  const rising = known && (levels[0] as number) - (levels[TANK_STREAK - 1] as number) >= RISING_POINTS;
  const blocked = recent.every(restricted);

  const reasons: TankAssessment['reasons'] = [];
  if (severity !== 'normal') reasons.push('TANK_HIGH');
  if (blocked) {
    reasons.push('FLOW_RESTRICTED');
    if (severity === 'normal') severity = 'warning';
    else if (severity === 'warning' && rising) severity = 'critical';
  }
  if (severity !== 'normal' && rising) reasons.push('TANK_RISING');
  return { severity, reasons };
}
