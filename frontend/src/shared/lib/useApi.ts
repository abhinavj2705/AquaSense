import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.ts';
import { POLL_MS } from '../api/index.ts';

export interface Loaded<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  refresh: () => void;
}

/**
 * Fetch on mount, when `key` changes, and every `pollMs` while the tab is visible
 * (0 turns polling off).
 * The last good data stays on screen if a refresh fails.
 */
export function useApi<T>(load: () => Promise<T>, key = '', pollMs = POLL_MS): Loaded<T> {
  const [state, setState] = useState<{ key: string; data: T | null; error: ApiError | null; loading: boolean }>(
    { key, data: null, error: null, loading: true },
  );
  const latest = useRef(0);
  const pending = useRef(false);
  const loadRef = useRef(load);
  loadRef.current = load;

  const run = useCallback(async () => {
    const id = ++latest.current;
    pending.current = true;
    try {
      const data = await loadRef.current();
      if (id === latest.current) setState({ key, data, error: null, loading: false });
    } catch (err) {
      const error = err instanceof ApiError ? err : new ApiError('UNKNOWN', String(err), 0);
      if (id === latest.current) {
        setState((old) => ({ key, data: old.key === key ? old.data : null, error, loading: false }));
      }
    } finally {
      if (id === latest.current) pending.current = false;
    }
  }, [key]);

  useEffect(() => {
    void run();
    const timer = pollMs > 0 ? setInterval(() => {
      // Never stack a poll on a request that is still in flight.
      if (document.visibilityState === 'visible' && !pending.current) void run();
    }, pollMs) : undefined;
    return () => {
      latest.current += 1;
      clearInterval(timer);
    };
  }, [run, pollMs]);

  const current = state.key === key;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: !current || state.loading,
    refresh: () => void run(),
  };
}
