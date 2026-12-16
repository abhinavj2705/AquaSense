import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../shared/api/index.ts';
import { googleConfigured, signInWithGoogle, useDemoToken } from '../auth/session.ts';

const failure = (error: unknown) => {
  const code = (error as { code?: string }).code ?? '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Sign-in cancelled.';
  }
  if (code === 'auth/popup-blocked') return 'Your browser blocked the sign-in window. Allow pop-ups and try again.';
  return error instanceof Error ? error.message : 'Sign-in failed.';
};

export function AuthPage({ mode }: { mode: 'signin' | 'register' }) {
  const register = mode === 'register';
  // undefined while asking the server; null when it is not the demo.
  const [demo, setDemo] = useState<{ id: string; name: string }[] | null | undefined>(undefined);
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [message, setMessage] = useState('');

  useEffect(() => {
    api
      .ready()
      .then(async ({ data }) => setDemo(data.storage === 'in-memory' ? (await api.demoPersonas()).data : null))
      .catch(() => {
        setDemo(null);
        setMessage('The server cannot be reached. Sign-in will not work until it is running.');
      });
  }, []);

  // The demo server does not accept Google tokens, so it is not offered there.
  const google = googleConfigured && demo === null;

  async function attempt(work: () => Promise<void>) {
    setMessage('');
    setState('busy');
    try {
      await work();
      setState('done');
      location.hash = '#/app';
    } catch (error) {
      setState('idle');
      setMessage(failure(error));
    }
  }
  const demoSignIn = (persona: string, name?: string) =>
    attempt(async () => useDemoToken((await api.demoSignIn(persona, name)).data.token));

  function createDemoAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void demoSignIn('new', String(new FormData(event.currentTarget).get('name') ?? ''));
  }

  const busy = state === 'busy';
  return (
    <main className="auth">
      <section className="card">
        <p><a href="#/">← Back to home</a></p>
        <nav className="tabs" aria-label="Account">
          <a href="#/signin" aria-current={register ? undefined : 'page'}>Sign In</a>
          <a href="#/register" aria-current={register ? 'page' : undefined}>Create Account</a>
        </nav>
        <h1>{register ? 'Create your account' : 'Sign in to AquaSense'}</h1>
        <p>
          {register
            ? 'Register with your Google account. New accounts wait for an administrator to approve them and assign a role.'
            : 'Use the Google account you registered with. You will be taken to your dashboard.'}
        </p>

        <button className="google" disabled={!google || busy} onClick={() => attempt(signInWithGoogle)}>
          <span aria-hidden="true">G</span> {register ? 'Sign up with Google' : 'Sign in with Google'}
        </button>
        {!google && demo !== undefined && (
          <p className="muted">
            {demo ? 'Google sign-in is off in the local demonstration.' : 'Google sign-in is not configured on this installation.'}
          </p>
        )}

        {demo && (
          <div className="demo-access">
            <p className="muted">
              <strong>Local demonstration access.</strong> Not Google sign-in; accounts reset when the server restarts.
            </p>
            {register ? (
              <form onSubmit={createDemoAccount}>
                <label className="field">
                  <span>Your name</span>
                  <input name="name" required maxLength={60} autoComplete="name" />
                </label>
                <button className="primary" disabled={busy}>Create demo account</button>
              </form>
            ) : (
              <div className="choices">
                {demo.map((p) => <button key={p.id} disabled={busy} onClick={() => demoSignIn(p.id)}>{p.name}</button>)}
              </div>
            )}
          </div>
        )}

        {busy && <p role="status" className="loading">Signing in…</p>}
        {state === 'done' && <p role="status" className="notice good">Signed in.</p>}
        {message && <p role="alert" className="notice critical">{message}</p>}
        <p className="muted consent">
          By continuing you accept the <a href="#/terms">Terms of Service</a> and <a href="#/privacy">Privacy Policy</a>.
        </p>
      </section>
    </main>
  );
}
