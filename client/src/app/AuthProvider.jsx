import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';

// Sesiunea utilizatorului. Cookie-ul de sesiune e httpOnly, deci clientul nu îl vede: află cine
// e autentificat doar întrebând serverul (GET /api/auth/me).
//
// status:
// - 'loading': încă nu s-a primit răspunsul de la /auth/me;
// - 'ready': se știe răspunsul; user e utilizatorul { id, email, role } sau null;
// - 'error': serverul nu a putut răspunde (alt motiv decât 401); refresh() reîncearcă.

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', user: null, error: null });

  const refresh = useCallback(async (signal) => {
    setState((previous) => ({ ...previous, status: 'loading', error: null }));
    try {
      const user = await api('/auth/me', { signal });
      setState({ status: 'ready', user, error: null });
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (error.status === 401) setState({ status: 'ready', user: null, error: null });
      else setState({ status: 'error', user: null, error });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  // După un login reușit, pagina de login pune aici utilizatorul primit de la server.
  const signIn = useCallback((user) => setState({ status: 'ready', user, error: null }), []);

  // Dacă serverul nu răspunde, sesiunea rămâne activă și eroarea ajunge la apelant: altfel
  // interfața ar arăta „deconectat”, deși cookie-ul ar fi încă valid.
  const signOut = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' });
    setState({ status: 'ready', user: null, error: null });
  }, []);

  const value = useMemo(
    () => ({ ...state, refresh, signIn, signOut }),
    [state, refresh, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Sesiunea curentă: { status, user, error, refresh, signIn, signOut }. */
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth se folosește doar în interiorul lui <AuthProvider>');
  return value;
}
