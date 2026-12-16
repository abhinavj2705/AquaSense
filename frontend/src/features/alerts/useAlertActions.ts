import { useEffect, useRef, useSyncExternalStore } from 'react';
import { api } from '../../shared/api/index.ts';
import { createAlertActions } from './alertActions.ts';

export const alertActions = createAlertActions(api);

/** Action state; calls `reload` after each finished action. */
export function useAlertActions(reload: () => void) {
  const state = useSyncExternalStore(alertActions.subscribe, alertActions.getSnapshot);
  const seen = useRef(state.version);
  useEffect(() => {
    if (seen.current === state.version) return;
    seen.current = state.version;
    reload();
  });
  return state;
}
