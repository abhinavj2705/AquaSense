import { endSession, getToken } from '../../features/auth/session.ts';
import { createClient } from './client.ts';

export const api = createClient(import.meta.env.VITE_API_BASE_URL ?? '', undefined, getToken, endSession);
export const POLL_MS = Number(import.meta.env.VITE_POLL_MS) || 60_000;
