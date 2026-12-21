import { errorMessage } from './query.js';

// Stările comune ale paginilor din zonă: încărcare, eroare, niciun rezultat.

export function Loading({ children = 'Se încarcă…' }) {
  return (
    <p className="ds-status" role="status" aria-live="polite">
      {children}
    </p>
  );
}

export function ErrorMessage({ error, context, onRetry }) {
  return (
    <div className="ds-error" role="alert">
      <p>{errorMessage(error, context)}</p>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Încearcă din nou
        </button>
      )}
    </div>
  );
}

export function Empty({ children }) {
  return <p className="ds-empty">{children}</p>;
}
