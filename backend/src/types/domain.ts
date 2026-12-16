export type ZoneStatus = 'active' | 'inactive' | 'maintenance';
export type SensorType = 'flow' | 'pressure' | 'combined';
export type SensorStatus = 'online' | 'offline' | 'maintenance';

export interface ExpectedFlowRate {
  min: number;
  max: number;
  unit: 'L/min';
}

export interface ExpectedPressure {
  min: number;
  max: number;
  unit: 'bar';
}

export interface PipelineZone {
  id: string;
  name: string;
  description: string | null;
  expectedFlowRate: ExpectedFlowRate;
  expectedPressure: ExpectedPressure;
  status: ZoneStatus;
  sensorCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface Sensor {
  id: string;
  deviceId: string;
  name: string;
  zoneId: string;
  zoneName: string;
  type: SensorType;
  status: SensorStatus;
  lastSeenAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}
