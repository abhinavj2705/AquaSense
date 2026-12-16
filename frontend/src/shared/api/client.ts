import type {
  Alert, DetectionEvent, Health, IngestResult, Page, Readiness, ReadingInput, Reading, Sensor, SensorInput, Zone, ZoneInput,
  AccessInput, AuditEntry, SignInEvent, User, NetworkMap,
  Area, Complaint, ComplaintChange, ComplaintInput, Worker,
} from './types.ts';

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  /** Field messages from a VALIDATION_ERROR. */
  readonly details: string[];

  constructor(code: string, message: string, status: number, details: string[] = []) {
    super(message);
    this.details = details;
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

type Query = Record<string, string | number | undefined>;

const TIMEOUT_MS = 15_000;

const unreachable = (status: number, method: string) =>
  new ApiError(
    'BACKEND_UNREACHABLE',
    method === 'GET'
      ? 'Cannot reach the AquaSense backend.'
      // A write may have been applied even though no answer came back.
      : 'The backend did not answer. Check the list before trying again.',
    status,
  );

const detailsOf = (details: unknown): string[] =>
  Array.isArray(details)
    ? details.map((d) => `${d?.path?.join('.') ?? ''}: ${d?.message ?? ''}`)
    : [];

export function createClient(
  baseUrl: string,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
  getToken: () => Promise<string | null> = async () => null,
  onSessionExpired: () => void = () => {},
) {
  async function request<B>(path: string, query: Query = {}, method = 'GET', payload?: unknown): Promise<B> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') params.set(key, String(value));
    }
    const search = params.size > 0 ? `?${params}` : '';

    const token = await getToken();
    const headers = {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
    };
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/api${path}${search}`, {
        method,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers,
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      });
    } catch {
      throw unreachable(0, method);
    }
    // A proxy or crashed server answers without the JSON envelope.
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 401 && token) onSessionExpired();
      const error = body?.error;
      throw error?.code
        ? new ApiError(error.code, error.message, response.status, detailsOf(error.details))
        : unreachable(response.status, method);
    }
    if (!body) throw unreachable(response.status, method);
    return body as B;
  }

  const patchAlert = (id: string, action: 'acknowledge' | 'resolve') =>
    request<{ data: Alert }>(`/alerts/${encodeURIComponent(id)}/${action}`, {}, 'PATCH');

  return {
    me: () => request<{ data: User }>('/me'),
    users: () => request<{ data: User[] }>('/users'),
    setAccess: (uid: string, input: AccessInput) =>
      request<{ data: User }>(`/users/${encodeURIComponent(uid)}/access`, {}, 'PATCH', input),
    audit: () => request<{ data: AuditEntry[] }>('/audit'),
    networkMap: () => request<{ data: NetworkMap }>('/network-map'),
    signIns: () => request<{ data: SignInEvent[] }>('/sign-ins'),
    demoPersonas: () => request<{ data: { id: string; name: string }[] }>('/demo/personas'),
    demoSignIn: (persona: string, name?: string, role?: string) =>
      request<{ data: { token: string } }>('/demo/session', {}, 'POST', { persona, name, role }),
    areas: () => request<{ data: Area[] }>('/areas'),
    workers: () => request<{ data: Worker[] }>('/workers'),
    complaints: () => request<{ data: Complaint[] }>('/complaints'),
    createComplaint: (input: ComplaintInput) =>
      request<{ data: Complaint }>('/complaints', {}, 'POST', input),
    changeComplaint: (id: string, input: ComplaintChange) =>
      request<{ data: Complaint }>(`/complaints/${encodeURIComponent(id)}`, {}, 'PATCH', input),
    health: () => request<{ data: Health }>('/health'),
    createZone: (input: ZoneInput) => request<{ data: Zone }>('/zones', {}, 'POST', input),
    createSensor: (input: SensorInput) => request<{ data: Sensor }>('/sensors', {}, 'POST', input),
    sendReading: (input: ReadingInput) =>
      request<IngestResult>('/sensors/readings', {}, 'POST', input),
    ready: () => request<{ data: Readiness }>('/health/ready'),
    zones: (query?: Query) => request<Page<Zone>>('/zones', query),
    sensors: (query?: Query) => request<Page<Sensor>>('/sensors', query),
    readings: (query?: Query) => request<Page<Reading>>('/readings', query),
    events: (query?: Query) => request<Page<DetectionEvent>>('/detection-events', query),
    alerts: (query?: Query) => request<Page<Alert>>('/alerts', query),
    acknowledge: (id: string) => patchAlert(id, 'acknowledge'),
    resolve: (id: string) => patchAlert(id, 'resolve'),
  };
}
