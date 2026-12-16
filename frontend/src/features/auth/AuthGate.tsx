import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../../shared/api/client.ts';
import { api } from '../../shared/api/index.ts';
import type { User } from '../../shared/api/types.ts';
import type { Role } from '../../shared/lib/access.ts';
import { getToken, googleConfigured, signInWithGoogle, signOut, useDemoToken } from './session.ts';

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

  if (state.kind === 'loading') return <Screen title="Checking your sign-in…" />;
  if (state.kind === 'signedOut') return <SignIn onSignedIn={check} />;
  if (state.kind === 'error') {
    return (
      <Screen title="Sign-in is not available">
        <p role="alert">{state.message}</p>
        <div className="actions">
          <button onClick={check}>Try again</button>
          <button onClick={signOut}>Sign out</button>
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
          <button onClick={signOut}>Sign out</button>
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

function SignIn({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [demo, setDemo] = useState<{ id: string; name: string }[] | null>(null);
  const [message, setMessage] = useState('');

  // Demo identities exist only when the in-memory demo server says it is one.
  useEffect(() => {
    api
      .ready()
      .then(async ({ data }) => {
        if (data.storage === 'in-memory') setDemo((await api.demoPersonas()).data);
      })
      .catch(() => undefined);
  }, []);

  const attempt = (work: () => Promise<void>) => async () => {
    setMessage('');
    try {
      await work();
      await onSignedIn();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Sign-in failed');
    }
  };

  return (
    <Screen title="Sign in">
      {googleConfigured ? (
        <button className="primary" onClick={attempt(signInWithGoogle)}>Sign in with Google</button>
      ) : (
        <p>Google sign-in is not configured in this installation.</p>
      )}
      {demo && (
        <>
          <p><span className="tag">DEMO MODE</span> Choose a demo identity. This is not Google sign-in, and data resets on restart.</p>
          <div className="choices">
            {demo.map((persona) => (
              <button
                key={persona.id}
                onClick={attempt(async () => useDemoToken((await api.demoSignIn(persona.id)).data.token))}
              >
                {persona.name}
              </button>
            ))}
          </div>
        </>
      )}
      {message && <p className="notice critical" role="alert">{message}</p>}
    </Screen>
  );
}
