import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthProvider.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import { roleLabel } from './pages.jsx';
import { LOGIN_PATH } from './routing.js';

/**
 * Cadrul comun al paginilor: antet cu meniul construit din paginile zonelor, utilizatorul
 * curent și deconectarea. Pe ecran îngust, meniul se deschide dintr-un buton.
 */
export default function Layout({ menu }) {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutError, setLogoutError] = useState(null);

  // La schimbarea paginii, meniul de pe telefon se închide.
  useEffect(() => setMenuOpen(false), [location.pathname]);

  async function handleLogout() {
    setLogoutError(null);
    try {
      await signOut();
      navigate(LOGIN_PATH, { replace: true });
    } catch (error) {
      setLogoutError(`Deconectarea nu a reușit: ${error.message}`);
    }
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-bar">
          <Link to="/" className="app-brand">
            Analiză de date
          </Link>
          {menu.length > 0 && (
            <button
              type="button"
              className="app-menu-toggle"
              aria-expanded={menuOpen}
              aria-controls="app-nav"
              onClick={() => setMenuOpen((open) => !open)}
            >
              Meniu
            </button>
          )}
        </div>

        <nav
          id="app-nav"
          className={`app-nav${menuOpen ? ' app-nav-open' : ''}`}
          aria-label="Meniu principal"
        >
          <ul>
            {menu.map((item) => (
              <li key={item.path}>
                <NavLink
                  to={item.path}
                  className={item.role === 'admin' ? 'app-nav-admin' : undefined}
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
          {user && (
            <div className="app-user">
              <span>
                {user.email} <small>({roleLabel(user.role)})</small>
              </span>
              <button type="button" onClick={handleLogout}>
                Deconectare
              </button>
            </div>
          )}
        </nav>
      </header>

      {logoutError && (
        <p className="app-alert" role="alert">
          {logoutError}
        </p>
      )}

      <main className="app-main">
        <ErrorBoundary key={location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}
