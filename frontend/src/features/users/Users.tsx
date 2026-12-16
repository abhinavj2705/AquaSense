import { useState } from 'react';
import { api } from '../../shared/api/index.ts';
import type { User, Zone } from '../../shared/api/types.ts';
import { useUser } from '../auth/AuthGate.tsx';
import { Async, Card, EmptyState, PageHeader } from '../../shared/components/ui.tsx';
import { assignableRoles, ROLE_LABELS, type Role } from '../../shared/lib/access.ts';
import { useApi } from '../../shared/lib/useApi.ts';

function AccountCard({ user, zones, onSaved }: { user: User; zones: Zone[]; onSaved: () => void }) {
  const me = useUser();
  const [role, setRole] = useState<Role>(user.role ?? 'CITIZEN');
  const [zoneIds, setZoneIds] = useState(user.zoneIds);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const finalRejection = me.role === 'ADMIN' && user.status === 'REJECTED';
  const locked = user.uid === me.uid || user.role === 'SUPER_ADMIN' || finalRejection;

  async function save(status: 'APPROVED' | 'REJECTED') {
    setBusy(true);
    setMessage('');
    try {
      await api.setAccess(user.uid, status === 'APPROVED'
        ? { status, role, zoneIds: role === 'CITIZEN' ? [] : zoneIds }
        : { status });
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2>{user.name || user.email}</h2>
      <p className="muted">
        {user.email} · {user.status.toLowerCase()}
        {user.role && ` · ${ROLE_LABELS[user.role]}`}
      </p>
      {locked ? (
        <p className="muted">{user.uid === me.uid ? 'You cannot change your own access.'
          : finalRejection ? 'Only a Super Admin can restore a rejected account.'
            : 'This account cannot be changed.'}</p>
      ) : (
        <>
          <label className="field">
            <span>Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {assignableRoles(me.role).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </label>
          {role !== 'CITIZEN' && (
            <fieldset>
              <legend>Region (zones)</legend>
              {zones.map((z) => (
                <label key={z.id} className="check">
                  <input
                    type="checkbox"
                    checked={zoneIds.includes(z.id)}
                    onChange={(e) =>
                      setZoneIds(e.target.checked ? [...zoneIds, z.id] : zoneIds.filter((id) => id !== z.id))}
                  />
                  {z.name}
                </label>
              ))}
            </fieldset>
          )}
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => save('APPROVED')}>
              {user.status === 'APPROVED' ? 'Save' : 'Approve'}
            </button>
            <button disabled={busy} onClick={() => save('REJECTED')}>Reject</button>
          </div>
          {message && <p className="notice critical" role="alert">{message}</p>}
        </>
      )}
    </Card>
  );
}

export function Users() {
  const users = useApi(api.users);
  const zones = useApi(() => api.zones({ limit: 100 }));
  return (
    <>
      <PageHeader title="Users" subtitle="Approve accounts and assign roles and regions">
        <button onClick={() => { users.refresh(); zones.refresh(); }}>Refresh</button>
      </PageHeader>
      <Async result={users}>
        {({ data }) =>
          data.length === 0 ? (
            <Card><EmptyState title="No accounts" hint="Accounts appear after people sign in." /></Card>
          ) : (
            <div className="grid-two">
              {[...data]
                .sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING'))
                .map((user) => (
                  <AccountCard
                    key={`${user.uid}-${user.status}-${user.role}`}
                    user={user}
                    zones={zones.data?.data ?? []}
                    onSaved={users.refresh}
                  />
                ))}
            </div>
          )
        }
      </Async>
    </>
  );
}
