import { useEffect, useState } from 'react';
import { getHealth } from './api/client.js';

// Pagina de pornire: apelează endpointul de test al serverului (GET /api/health)
// și arată dacă serverul și baza de date răspund. Restul interfeței vine la M3.
export default function App() {
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    getHealth(controller.signal)
      .then((data) => setState({ status: 'ok', data }))
      .catch((error) => {
        if (error.name !== 'AbortError') setState({ status: 'error', error });
      });
    return () => controller.abort();
  }, []);

  return (
    <main>
      <h1>Analiză interactivă de date</h1>
      <h2>Starea serverului</h2>
      {state.status === 'loading' && <p>Se verifică…</p>}
      {state.status === 'ok' && (
        <p role="status">
          Server: <strong>{state.data.status}</strong>, baza de date: <strong>{state.data.database}</strong>
        </p>
      )}
      {state.status === 'error' && (
        <p role="alert">
          Serverul nu a răspuns corect: {state.error.message}
          {state.error.status ? ` (${state.error.status})` : ''}
        </p>
      )}
    </main>
  );
}
