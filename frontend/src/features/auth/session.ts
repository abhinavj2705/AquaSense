/**
 * Where the bearer token comes from: Google sign-in through Firebase when it is
 * configured, or a demo identity issued by the in-memory demo server.
 */
import type { Auth } from 'firebase/auth';

const DEMO_KEY = 'aquasense.demoToken';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const googleConfigured = Object.values(config).every(Boolean);

let loading: Promise<Auth> | null = null;

/** The SDK is only downloaded when Google sign-in is configured. */
function firebaseAuth(): Promise<Auth> {
  loading ??= (async () => {
    const [{ initializeApp }, { getAuth }] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
    ]);
    const auth = getAuth(initializeApp(config));
    await auth.authStateReady();
    return auth;
  })();
  return loading;
}

export async function getToken(): Promise<string | null> {
  const demo = sessionStorage.getItem(DEMO_KEY);
  if (demo) return demo;
  if (!googleConfigured) return null;
  return (await (await firebaseAuth()).currentUser?.getIdToken()) ?? null;
}

export async function signInWithGoogle(): Promise<void> {
  const auth = await firebaseAuth();
  const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
  await signInWithPopup(auth, new GoogleAuthProvider());
}

export function useDemoToken(token: string): void {
  sessionStorage.setItem(DEMO_KEY, token);
}

let ending = false;

/** The server no longer accepts this session: clear it and ask to sign in again. */
export function endSession(): void {
  if (ending) return;
  ending = true;
  void signOut('#/signin');
}

/** Reloads afterwards, so nothing from the previous account stays in memory. */
export async function signOut(to = ''): Promise<void> {
  sessionStorage.removeItem(DEMO_KEY);
  if (googleConfigured) await (await firebaseAuth()).signOut();
  location.hash = to;
  location.reload();
}
