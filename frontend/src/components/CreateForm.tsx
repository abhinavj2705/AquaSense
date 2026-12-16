import { useState, type ReactNode } from 'react';
import { ApiError } from '../api/client.ts';

/** A form that reports success only after the backend has confirmed it. */
export function CreateForm({ title, submitLabel, onCreate, children }: {
  title: string;
  submitLabel: string;
  /** Returns the success message. */
  onCreate: (values: Record<string, string>) => Promise<string>;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  return (
    <section className="card">
      <h2>{title}</h2>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          setBusy(true);
          setDone(null);
          setError(null);
          try {
            setDone(await onCreate(Object.fromEntries(new FormData(form)) as Record<string, string>));
            form.reset();
          } catch (err) {
            setError(err instanceof ApiError ? err : new ApiError('UNKNOWN', String(err), 0));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="fields">{children}</div>
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
      </form>
      {done && <p className="notice good" role="status">✓ {done}</p>}
      {error && (
        <div className="notice critical" role="alert">
          <p>▲ {error.message} <code>{error.code}</code></p>
          {error.details.length > 0 && <ul>{error.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        </div>
      )}
    </section>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="muted">{label}</span>
      {children}
    </label>
  );
}
