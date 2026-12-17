import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../shared/api/index.ts';
import { googleConfigured, signInWithGoogle, useDemoToken } from '../auth/session.ts';
import { PipeArt, RolePicker } from './Showcase.tsx';

const failure = (error: unknown) => {
  const code = (error as { code?: string }).code ?? '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Sign-in cancelled.';
  }
  if (code === 'auth/configuration-not-found' || code === 'auth/operation-not-allowed') {
    return 'Google sign-in is not switched on for this Firebase project yet. For the demo, set DEMO_MODE=true in backend/.env and restart.';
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

  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let timer: number | undefined;
    let left = false;
    // Keeps trying, so the page recovers by itself once the server is started.
    const check = () =>
      api
        .ready()
        .then(async ({ data }) => {
          const personas = data.storage === 'in-memory' ? (await api.demoPersonas()).data : null;
          if (!left) { setDemo(personas); setOffline(false); }
        })
        .catch(() => {
          if (left) return;
          setOffline(true);
          timer = window.setTimeout(check, 3000);
        });
    void check();
    return () => { left = true; window.clearTimeout(timer); };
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
  const demoSignIn = (persona: string, name?: string, role?: string) =>
    attempt(async () => useDemoToken((await api.demoSignIn(persona, name, role)).data.token));

  function createDemoAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void demoSignIn('new', String(form.get('name') ?? ''), String(form.get('role') ?? ''));
  }

  const busy = state === 'busy';
  return (
    <main className="auth">
      <section className="auth-side">
        <h2>One platform, five ways in</h2>
        <p>Choose a role to see what it opens. An administrator gives you your role after you register.</p>
        <RolePicker />
        <PipeArt />
      </section>
      <section className="card">
        <p><a href="#/">← Back to home</a></p>
        <nav className="tabs" aria-label="Account">
          <a href="#/signin" aria-current={register ? undefined : 'page'}>Sign In</a>
          <a href="#/register" aria-current={register ? 'page' : undefined}>Create Account</a>
        </nav>
        <h1>{register ? 'Create your account' : 'Sign in to AquaSense'}</h1>
        <p>
          {demo
            ? register
              ? 'Enter a name, pick a role and you are in. No Google account needed.'
              : 'Pick who you want to be. No password needed.'
            : register
            ? 'Register with your Google account. New accounts wait for an administrator to approve them and assign a role.'
            : 'Use the Google account you registered with. You will be taken to your dashboard.'}
        </p>

        {demo === null && (
          <button className="google" disabled={!google || busy} onClick={() => attempt(signInWithGoogle)}>
            <span aria-hidden="true">G</span> {register ? 'Sign up with Google' : 'Sign in with Google'}
          </button>
        )}
        {offline && (
          <p role="alert" className="notice critical">
            The server is not running. Start it with <code>npm run dev:demo</code>, or double-click <code>start-demo.cmd</code>. This page reconnects by itself.
          </p>
        )}
        {demo === null && !google && <p className="muted">Google sign-in is not set up on this installation yet.</p>}
        <ol className="journey">
          <li className={register ? 'now' : 'past'}>Register</li>
          <li>Get approved</li>
          <li className={register ? '' : 'now'}>Open your dashboard</li>
        </ol>

        {demo && (
          <div className="demo-access">
            <p className="muted">
              <strong>Demo mode.</strong> Not a real login. Accounts and data reset when the server restarts.
            </p>
            {register ? (
              <form onSubmit={createDemoAccount}>
                <label className="field">
                  <span>Your name</span>
                  <input name="name" required maxLength={60} autoComplete="name" />
                </label>
                <label className="field">
                  <span>Join as</span>
                  <select name="role" defaultValue="CITIZEN">
                    <option value="CITIZEN">Citizen</option>
                    <option value="WORKER">Field Worker</option>
                    <option value="REGION_OFFICER">Region Officer</option>
                    <option value="ADMIN">Admin</option>
                    <option value="">Wait for approval (see that step)</option>
                  </select>
                </label>
                <button className="primary" disabled={busy}>Create account</button>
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
