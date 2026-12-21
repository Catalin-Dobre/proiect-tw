import { useCallback, useEffect, useState } from 'react';
import { listAnalyses, listDatasets, listUsers, transition } from './api.js';
import {
  decisionError,
  decisionSuccess,
  describeConfig,
  indexBy,
  pendingReviews,
  rejectCommentError,
} from './review.js';

// Coada de revizuire a adminului: analizele trimise (SUBMITTED), cu „Publică” și „Respinge”.
// Fiecare decizie trimite versiunea văzută pe ecran; dacă analiza s-a schimbat între timp,
// serverul răspunde 409 și adminul e rugat să reîncarce lista.
export default function ReviewPage() {
  const [state, setState] = useState({ status: 'loading', queue: [], error: null });
  const [owners, setOwners] = useState(new Map());
  const [datasets, setDatasets] = useState(new Map());
  const [notice, setNotice] = useState(null);

  const load = useCallback(async (signal) => {
    setState((previous) => ({ ...previous, status: 'loading', error: null }));
    // Emailurile și numele seturilor doar ajută la citire: dacă nu vin, coada se afișează oricum.
    const [analyses, users, sets] = await Promise.allSettled([
      listAnalyses(signal),
      listUsers(signal),
      listDatasets(signal),
    ]);
    if (signal?.aborted) return;

    if (analyses.status === 'rejected') {
      setState({ status: 'error', queue: [], error: analyses.reason });
      return;
    }
    if (users.status === 'fulfilled') setOwners(indexBy(users.value, (user) => user.email));
    if (sets.status === 'fulfilled') setDatasets(indexBy(sets.value, (set) => set.name));
    setState({ status: 'ready', queue: pendingReviews(analyses.value), error: null });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function handleDecided(analysis, action) {
    setState((previous) => ({
      ...previous,
      queue: previous.queue.filter((item) => item.id !== analysis.id),
    }));
    setNotice(decisionSuccess(analysis, action));
  }

  function reload() {
    setNotice(null);
    load();
  }

  return (
    <section className="admin-page">
      <h1>Revizuire analize</h1>
      <p className="admin-summary">
        Analizele trimise de analiști așteaptă aici publicarea sau respingerea.
      </p>

      {notice && (
        <p className="admin-notice admin-notice-success" role="status">
          {notice}
        </p>
      )}

      {state.status === 'loading' && (
        <p className="app-status" role="status" aria-live="polite">
          Se încarcă analizele trimise…
        </p>
      )}

      {state.status === 'error' && (
        <div className="admin-notice admin-notice-error" role="alert">
          <p>
            {state.error?.status === 0
              ? 'Serverul nu răspunde.'
              : 'Analizele nu au putut fi încărcate.'}
          </p>
          <button type="button" onClick={reload}>
            Încearcă din nou
          </button>
        </div>
      )}

      {state.status === 'ready' && (
        <>
          <div className="admin-buttons">
            <button type="button" onClick={reload}>
              Reîncarcă lista
            </button>
          </div>
          {state.queue.length === 0 ? (
            <p className="admin-empty">Nicio analiză nu așteaptă revizuirea.</p>
          ) : (
            <ul className="admin-cards">
              {state.queue.map((analysis) => (
                <ReviewCard
                  key={`${analysis.id}-${analysis.version}`}
                  analysis={analysis}
                  owner={owners.get(analysis.ownerId)}
                  dataset={datasets.get(analysis.datasetId)}
                  onDecided={handleDecided}
                  onReload={reload}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function ReviewCard({ analysis, owner, dataset, onDecided, onReload }) {
  const [rejecting, setRejecting] = useState(false);
  const [comment, setComment] = useState('');
  const [commentError, setCommentError] = useState(null);
  const [pending, setPending] = useState(null); // 'publish' | 'reject' | null
  const [error, setError] = useState(null); // { text, stale }

  const config = describeConfig(analysis.config);
  const commentId = `reject-comment-${analysis.id}`;

  async function decide(action) {
    let body = { action, version: analysis.version };
    if (action === 'reject') {
      const problem = rejectCommentError(comment);
      setCommentError(problem);
      if (problem) return;
      body = { ...body, comment: comment.trim() };
    }

    setPending(action);
    setError(null);
    try {
      await transition(analysis.id, body);
      onDecided(analysis, action);
    } catch (failure) {
      setError(decisionError(failure));
      setPending(null);
    }
  }

  const busy = pending !== null;

  return (
    <li className="admin-card">
      <h2>{analysis.name}</h2>
      <dl className="admin-meta">
        <dt>Proprietar</dt>
        <dd>{owner ?? `utilizatorul #${analysis.ownerId}`}</dd>
        <dt>Set de date</dt>
        <dd>{dataset ?? `setul #${analysis.datasetId}`}</dd>
        <dt>Calcul</dt>
        <dd>
          {config.metric}, grupat după {config.grouping}
        </dd>
        <dt>Filtre</dt>
        <dd>{config.filters}</dd>
        <dt>Grafic</dt>
        <dd>{config.chart}</dd>
      </dl>

      {error && (
        <div className="admin-notice admin-notice-error" role="alert">
          <p>{error.text}</p>
          {error.stale && (
            <button type="button" onClick={onReload}>
              Reîncarcă lista
            </button>
          )}
        </div>
      )}

      {rejecting ? (
        <div className="admin-reject">
          <label htmlFor={commentId}>Motivul respingerii</label>
          <textarea
            id={commentId}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            aria-invalid={commentError ? true : undefined}
            aria-describedby={commentError ? `${commentId}-error` : undefined}
            disabled={busy}
            autoFocus
          />
          {commentError && (
            <small id={`${commentId}-error`} className="admin-field-error">
              {commentError}
            </small>
          )}
          <div className="admin-buttons">
            <button type="button" onClick={() => decide('reject')} disabled={busy}>
              {pending === 'reject' ? 'Se respinge…' : 'Confirmă respingerea'}
            </button>
            <button
              type="button"
              onClick={() => {
                setRejecting(false);
                setCommentError(null);
              }}
              disabled={busy}
            >
              Renunță
            </button>
          </div>
        </div>
      ) : (
        <div className="admin-buttons">
          <button type="button" onClick={() => decide('publish')} disabled={busy}>
            {pending === 'publish' ? 'Se publică…' : 'Publică'}
          </button>
          <button type="button" onClick={() => setRejecting(true)} disabled={busy}>
            Respinge
          </button>
        </div>
      )}
    </li>
  );
}
