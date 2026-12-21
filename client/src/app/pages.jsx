import { Link } from 'react-router-dom';
import { useAuth } from './AuthProvider.jsx';

// Paginile cadrului: prima pagină, „acces interzis” și „pagina nu există”.

export function HomePage({ menu }) {
  const { user } = useAuth();
  return (
    <section className="app-panel">
      <h1>Analiză interactivă de date</h1>
      <p>
        Ești autentificat ca <strong>{user.email}</strong> ({roleLabel(user.role)}).
      </p>
      {menu.length > 0 ? (
        <>
          <h2>Unde vrei să mergi?</h2>
          <ul className="app-links">
            {menu.map((item) => (
              <li key={item.path}>
                <Link to={item.path}>{item.label}</Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>Nu există încă pagini disponibile pentru rolul tău.</p>
      )}
    </section>
  );
}

export function ForbiddenPage() {
  return (
    <section className="app-panel" role="alert">
      <h1>Acces interzis</h1>
      <p>Pagina aceasta este disponibilă doar administratorilor.</p>
      <p>
        <Link to="/">Înapoi la prima pagină</Link>
      </p>
    </section>
  );
}

export function NotFoundPage() {
  return (
    <section className="app-panel">
      <h1>Pagina nu există</h1>
      <p>Adresa deschisă nu corespunde niciunei pagini din aplicație.</p>
      <p>
        <Link to="/">Înapoi la prima pagină</Link>
      </p>
    </section>
  );
}

export const roleLabel = (role) => (role === 'admin' ? 'administrator' : 'analist');
