import type { Alert } from '../../shared/api/types.ts';

export const KIND_LABELS: Record<Alert['kind'], string> = {
  suspected_leak: 'Suspected leak',
  suspected_blockage: 'Suspected blockage',
  overflow_risk: 'Overflow risk',
};

export const SEVERITY_LABELS = { normal: 'Normal', warning: 'Warning', critical: 'Critical', emergency: 'Emergency' } as const;

/** What a person should check. AquaSense never operates valves or pumps. */
export const ADVICE: Record<Alert['kind'], string> = {
  suspected_leak: 'Inspect the pipeline near the sensor and confirm on site before closing anything.',
  suspected_blockage: 'Inspect downstream for an obstruction. Check the sensors too: a faulty one can look the same.',
  overflow_risk: 'Send a crew to the tank now and follow your overflow procedure. AquaSense does not stop the water.',
};

const WHY: Record<string, string> = {
  HIGH_FLOW: 'flow was above its limit',
  LOW_PRESSURE: 'pressure was below its minimum',
  TANK_HIGH: 'the tank level stayed above its threshold',
  FLOW_RESTRICTED: 'water kept entering while much less left downstream',
  TANK_RISING: 'the tank level kept rising',
};

export const why = (alert: Pick<Alert, 'reasons'>): string =>
  `For three readings in a row ${alert.reasons.map((r) => WHY[r] ?? r).join(', and ')}.`;
