/**
 * Acknowledge and resolve. Lives outside the page so a pending action stays
 * locked while the user moves between the list and the detail view.
 */
import { ApiError } from '../../shared/api/client.ts';
import type { Alert } from '../../shared/api/types.ts';

export type AlertAction = 'acknowledge' | 'resolve';

export interface ActionNotice {
  ok: boolean;
  text: string;
}

export interface ActionState {
  pending: Readonly<Record<string, AlertAction>>;
  notice: ActionNotice | null;
  /** Increases after every finished action, so views know to reload. */
  version: number;
}

type Send = Record<AlertAction, (id: string) => Promise<{ data: Alert }>>;

export const shortId = (id: string): string => (id.length > 10 ? `…${id.slice(-8)}` : id);

export function createAlertActions(send: Send) {
  let state: ActionState = { pending: {}, notice: null, version: 0 };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ActionState>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => state,
    dismiss: () => set({ notice: null }),
    async run(action: AlertAction, id: string): Promise<void> {
      if (state.pending[id]) return;
      set({ pending: { ...state.pending, [id]: action }, notice: null });
      let notice: ActionNotice;
      try {
        const { data } = await send[action](id);
        notice = { ok: true, text: `Alert ${shortId(id)} is ${data.status}.` };
      } catch (err) {
        const error = err instanceof ApiError ? err : new ApiError('UNKNOWN', String(err), 0);
        const lead = error.status === 409 ? 'Not allowed' : `Could not ${action} alert ${shortId(id)}`;
        notice = { ok: false, text: `${lead}: ${error.message} (${error.code})` };
      }
      const { [id]: _finished, ...pending } = state.pending;
      // Reload on failure too: the alert may have changed elsewhere.
      set({ pending, notice, version: state.version + 1 });
    },
  };
}
