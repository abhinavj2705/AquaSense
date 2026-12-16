import type { ReactNode } from 'react';
import { niceMax } from '../lib/format.ts';
import { Icon, type IconName } from './icons.tsx';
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

export function StatCard({ label, value, hint, icon = 'drop', warn, href }: {
  label: string;
  value: ReactNode;
  hint?: string | undefined;
  icon?: IconName;
  warn?: boolean;
  /** Where to go for the records behind the number. */
  href?: string | undefined;
}) {
  const Tag = href ? 'a' : 'section';
  return (
    <Tag className={`card stat${warn ? ' warn' : ''}`} href={href}>
      <span className="tile"><Icon name={icon} size={20} /></span>
      <div>
        <strong>{value}</strong>
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
    </Tag>
  );
}

/** Counts by category as labelled bars; the numbers are written out, not only drawn. */
export function Breakdown({ rows, ready }: {
  rows: { label: string; value: number; warn?: boolean }[];
  /** False while loading or after a failed load: that is not the same as zero. */
  ready: boolean;
}) {
  if (!ready) return <p className="muted">Not loaded yet.</p>;
  const max = niceMax(Math.max(5, ...rows.map((r) => r.value)));
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  return (
    <>
    <ul className="breakdown">
      {rows.map((r) => (
        <li key={r.label}>
          <span>{r.label}</span>
          <span className={`track${r.warn ? ' warn' : ''}`}><span style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <strong>{r.value}</strong>
        </li>
      ))}
    </ul>
    <p className="muted scale">{total === 0 ? 'No records yet.' : `Total ${total} · full bar = ${max}`}</p>
    </>
  );
}

export function ActivityFeed({ items }: { items: { id: string; title: string; at: string }[] }) {
  if (items.length === 0) return <EmptyState title="No activity yet" hint="Changes appear here as they happen." />;
  return (
    <ol className="feed">
      {items.map((i) => <li key={i.id}><span>{i.title}</span><small className="muted">{i.at}</small></li>)}
    </ol>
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

export function Badge({ status, tone = TONES[status], label = status }: { status: Status; tone?: Tone; label?: string }) {
  return (
    <span className={`badge ${tone}`}>
      <span aria-hidden="true">{ICONS[tone]}</span> {label}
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
