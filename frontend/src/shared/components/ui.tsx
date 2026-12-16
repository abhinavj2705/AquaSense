import type { ReactNode } from 'react';
import type { Loaded } from '../lib/useApi.ts';
import type { AlertStatus, DetectionEventStatus, SensorStatus, ZoneStatus } from '../api/types.ts';

export function PageHeader({ title, subtitle, children }: { title: string; subtitle: string; children?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        <p className="muted">{subtitle}</p>
      </div>
      <div className="actions">{children}</div>
    </header>
  );
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="card">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}

export function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <section className="card stat">
      <span className="muted">{label}</span>
      <strong>{value}</strong>
      {hint && <small className="muted">{hint}</small>}
    </section>
  );
}

type Tone = 'good' | 'warning' | 'critical' | 'neutral';
type Status = AlertStatus | DetectionEventStatus | SensorStatus | ZoneStatus | 'normal' | 'anomalous';

// Icon plus text, so status never relies on colour alone.
const ICONS: Record<Tone, string> = { good: '✓', warning: '!', critical: '▲', neutral: '•' };
const TONES: Record<Status, Tone> = {
  active: 'critical',
  acknowledged: 'warning',
  resolved: 'good',
  linked: 'warning',
  suppressed: 'neutral',
  open: 'warning',
  online: 'good',
  offline: 'critical',
  maintenance: 'warning',
  inactive: 'neutral',
  normal: 'good',
  anomalous: 'critical',
};

export function Badge({ status, tone = TONES[status] }: { status: Status; tone?: Tone }) {
  return (
    <span className={`badge ${tone}`}>
      <span aria-hidden="true">{ICONS[tone]}</span> {status}
    </span>
  );
}

export function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="state">
      <strong>{title}</strong>
      <p className="muted">{hint}</p>
    </div>
  );
}

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
}

export function Table<T extends { id: string }>({ columns, rows }: { columns: Column<T>[]; rows: T[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{columns.map((c) => <th key={c.header}>{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>{columns.map((c) => <td key={c.header}>{c.cell(row)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Loading and error handling around one request. */
export function Async<T>({ result, children }: { result: Loaded<T>; children: (data: T) => ReactNode }) {
  const { data, error, loading, refresh } = result;
  return (
    <>
      {error && (
        <div className="state error" role="alert">
          <strong>{data ? 'Could not refresh — showing older data' : 'Could not load data'}</strong>
          <p>
            {error.message} <code>{error.code}</code>
          </p>
          <button onClick={refresh}>Try again</button>
        </div>
      )}
      {data ? children(data) : loading && <div className="state loading" role="status">Loading…</div>}
    </>
  );
}
