import { getAuth } from 'firebase-admin/auth';
import { initFirebase } from '../../lib/firebase';
import { HttpError } from '../../utils/httpError';
import type { Identity } from './users';

export type VerifyToken = (token: string) => Promise<Identity>;

const unauthenticated = () => new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue');

/** Checks the signature, project, expiry and revocation of a Firebase ID token. */
export const verifyFirebaseToken: VerifyToken = async (token) => {
  try {
    initFirebase();
  } catch {
    throw new HttpError(503, 'AUTH_UNAVAILABLE', 'Sign-in is not configured on this server');
  }
  const decoded = await getAuth()
    .verifyIdToken(token, true)
    .catch(() => {
      throw unauthenticated();
    });
  // Human accounts are Google accounts with a verified address, nothing else.
  if (decoded.firebase?.sign_in_provider !== 'google.com' || !decoded.email_verified) {
    throw unauthenticated();
  }
  return {
    uid: decoded.uid,
    email: decoded.email ?? '',
    emailVerified: true,
    name: String(decoded['name'] ?? ''),
    authTime: decoded.auth_time,
  };
};
