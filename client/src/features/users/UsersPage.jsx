import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../app/AuthProvider.jsx';
import { changeRole, listUsers } from './api.js';
import {
  ROLE_LABELS,
  countByRole,
  countLabel,
  filterUsers,
  formatDate,
  loadError,
  otherRole,
  replaceUser,
  roleActionLabel,
  roleChangeError,
} from './users.js';

// Administrarea utilizatorilor: lista conturilor și schimbarea rolului.
// Adminul nu își poate schimba propriul rol (F3.7): butonul lipsește în dreptul lui, iar
// serverul refuză oricum cererea.
export default function UsersPage() {
  const { user: currentUser } = useAuth();
  const [state, setState] = useState({ status: 'loading', users: [], error: null });
  const [query, setQuery] = useState('');
  const [pendingId, setPendingId] = useState(null);
  const [notice, setNotice] = useState(null); // { type: 'success' | 'error', text }

  const load = useCallback(async (signal) => {
    setState((previous) => ({ ...previous, status: 'loading', error: null }));
    try {
      const users = await listUsers(signal);
      setState({ status: 'ready', users, error: null });
    } catch (error) {
      if (error.name !== 'AbortError') setState({ status: 'error', users: [], error });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function handleRoleChange(target) {
    const role = otherRole(target.role);
    setPendingId(target.id);
    setNotice(null);
    try {
      const updated = await changeRole(target.id, role);
      setState((previous) => ({ ...previous, users: replaceUser(previous.users, updated) }));
      setNotice({
        type: 'success',
        text: `${updated.email} are acum rolul ${ROLE_LABELS[updated.role].toLowerCase()}.`,
      });
    } catch (error) {
      setNotice({ type: 'error', text: `${target.email}: ${roleChangeError(error)}` });
    } finally {
      setPendingId(null);
    }
  }

  const visible = filterUsers(state.users, query);
  const counts = countByRole(state.users);

  return (
    <section className="admin-page">
      <h1>Utilizatori</h1>

      {state.status === 'loading' && (
        <p className="app-status" role="status" aria-live="polite">
          Se încarcă utilizatorii…
        </p>
      )}

      {state.status === 'error' && (
        <div className="admin-notice admin-notice-error" role="alert">
          <p>{loadError(state.error)}</p>
          <button type="button" onClick={() => load()}>
            Încearcă din nou
          </button>
        </div>
      )}

      {state.status === 'ready' && (
        <>
          <p className="admin-summary">
            {countLabel(state.users.length, 'cont', 'conturi')}:{' '}
            {countLabel(counts.admin, 'administrator', 'administratori')},{' '}
            {countLabel(counts.analyst, 'analist', 'analiști')}.
          </p>

          <label className="admin-search" htmlFor="users-search">
            Caută după email
            <input
              id="users-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="ex. ana@"
            />
          </label>

          {notice && (
            <p
              className={`admin-notice admin-notice-${notice.type}`}
              role={notice.type === 'error' ? 'alert' : 'status'}
            >
              {notice.text}
            </p>
          )}

          {visible.length === 0 ? (
            <p className="admin-empty">Niciun utilizator nu corespunde căutării.</p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Email</th>
                    <th scope="col">Rol</th>
                    <th scope="col">Cont creat</th>
                    <th scope="col">
                      <span className="admin-visually-hidden">Acțiuni</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((user) => {
                    const isSelf = user.id === currentUser?.id;
                    return (
                      <tr key={user.id}>
                        <td data-label="Email">
                          {user.email}
                          {isSelf && <span className="admin-badge">tu</span>}
                        </td>
                        <td data-label="Rol">{ROLE_LABELS[user.role] ?? user.role}</td>
                        <td data-label="Cont creat">{formatDate(user.createdAt)}</td>
                        <td className="admin-actions">
                          {isSelf ? (
                            <small className="admin-muted">Nu îți poți schimba propriul rol</small>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRoleChange(user)}
                              disabled={pendingId !== null}
                            >
                              {pendingId === user.id ? 'Se salvează…' : roleActionLabel(user.role)}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
