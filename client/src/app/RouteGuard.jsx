import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider.jsx';
import { ForbiddenPage } from './pages.jsx';
import { LOGIN_PATH, accessFor } from './routing.js';

/**
 * Afișează pagina doar dacă utilizatorul are voie s-o vadă:
 * neautentificat → login (cu adresa cerută păstrată în state.from), alt rol → „acces interzis”.
 */
export default function RouteGuard({ route, children }) {
  const { status, user, error, refresh } = useAuth();
  const location = useLocation();

  if (!route.public) {
    if (status === 'loading') {
      return (
        <p className="app-status" role="status" aria-live="polite">
          Se verifică sesiunea…
        </p>
      );
    }
    if (status === 'error') {
      return (
        <div className="app-panel" role="alert">
          <h1>Serverul nu răspunde</h1>
          <p>Nu am putut verifica sesiunea: {error.message}.</p>
          <button type="button" onClick={() => refresh()}>
            Încearcă din nou
          </button>
        </div>
      );
    }
  }

  const access = accessFor(route, user);
  if (access === 'login') {
    const from = `${location.pathname}${location.search}`;
    return <Navigate to={LOGIN_PATH} replace state={{ from }} />;
  }
  if (access === 'forbidden') return <ForbiddenPage />;
  return children;
}
