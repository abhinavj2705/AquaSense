import type { Alert } from '../../shared/api/types.ts';
import type { ActionState } from './alertActions.ts';
import { alertActions } from './useAlertActions.ts';

export const reasonText = (reasons: Alert['reasons']): string =>
  reasons.map((r) => r.replaceAll('_', ' ').toLowerCase()).join(', ');

export function AlertButtons({ alert, actions }: { alert: Alert; actions: ActionState }) {
  const pending = actions.pending[alert.id];
  if (alert.status === 'resolved') return <span className="muted">—</span>;
  return (
    <div className="actions">
      {alert.status === 'active' && (
        <button disabled={!!pending} onClick={() => void alertActions.run('acknowledge', alert.id)}>
          {pending === 'acknowledge' ? 'Acknowledging…' : 'Acknowledge'}
        </button>
      )}
      <button disabled={!!pending} onClick={() => void alertActions.run('resolve', alert.id)}>
        {pending === 'resolve' ? 'Resolving…' : 'Resolve'}
      </button>
    </div>
  );
}

export function ActionMessage({ actions }: { actions: ActionState }) {
  const { notice } = actions;
  if (!notice) return null;
  return (
    <div className={`banner ${notice.ok ? 'good' : 'critical'}`} role={notice.ok ? 'status' : 'alert'}>
      <span>{notice.ok ? '✓' : '▲'} {notice.text}</span>
      <button onClick={alertActions.dismiss}>Dismiss</button>
    </div>
  );
}
