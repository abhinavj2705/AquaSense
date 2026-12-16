import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../../shared/api/client.ts';
import { api } from '../../shared/api/index.ts';
import type { User } from '../../shared/api/types.ts';
import type { Role } from '../../shared/lib/access.ts';
import { getToken, signOut } from './session.ts';

export type ActiveUser = User & { role: Role };

const UserContext = createContext<ActiveUser | null>(null);
export const useUser = () => useContext(UserContext)!;

type State =
  | { kind: 'loading' }
  | { kind: 'signedOut' }
  | { kind: 'error'; message: string }
  | { kind: 'account'; user: User };

/** Renders the app only for an approved account. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ kind: 'loading' });

  const check = useCallback(async () => {
    try {
      if (!(await getToken())) return setState({ kind: 'signedOut' });
      setState({ kind: 'account', user: (await api.me()).data });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return setState({ kind: 'signedOut' });
      setState({ kind: 'error', message: error instanceof Error ? error.message : 'Sign-in failed' });
    }
  }, []);
  useEffect(() => void check(), [check]);
  useEffect(() => {
    if (state.kind === 'signedOut') location.replace('#/signin');
  }, [state.kind]);

  if (state.kind === 'loading' || state.kind === 'signedOut') return <Screen title="Checking your sign-in…" />;
  if (state.kind === 'error') {
    return (
      <Screen title="Sign-in is not available">
        <p role="alert">{state.message}</p>
        <div className="actions">
          <button onClick={check}>Try again</button>
          <button onClick={() => signOut()}>Sign out</button>
        </div>
      </Screen>
    );
  }

  const { user } = state;
  if (user.status !== 'APPROVED' || !user.role) {
    const rejected = user.status === 'REJECTED';
    return (
      <Screen title={rejected ? 'Access request rejected' : 'Waiting for approval'}>
        <p>
          {rejected
            ? 'An administrator rejected this account. Contact your water office if this is a mistake.'
            : 'Your account is registered. An administrator has to approve it before you can continue.'}
        </p>
        <p className="muted">Signed in as {user.email}</p>
        <div className="actions">
          {!rejected && <button onClick={check}>Check again</button>}
          <button onClick={() => signOut()}>Sign out</button>
        </div>
      </Screen>
    );
  }
  return <UserContext value={user as ActiveUser}>{children}</UserContext>;
}

export function Screen({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="gate">
      <section className="card">
        <p className="gate-brand">AquaSense · Water network management</p>
        <h1>{title}</h1>
        {children}
        <p className="muted disclaimer">Prototype. Not an official government service.</p>
      </section>
    </main>
  );
}
