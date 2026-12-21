import { useCallback, useEffect, useState } from 'react';

/**
 * Rulează o cerere de citire când se schimbă `deps` și întoarce { status, data, error, reload }.
 * Cererea anterioară se anulează (AbortController), deci un răspuns vechi, venit după unul
 * nou, nu suprascrie rezultatul afișat. `load` primește semnalul de anulare.
 * Cât se încarcă din nou, `data` rămâne cea veche, ca pagina să nu „sară”.
 */
export function useRequest(load, deps) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState((previous) => ({ ...previous, status: 'loading', error: null }));
    load(controller.signal)
      .then((data) => setState({ status: 'ok', data, error: null }))
      .catch((error) => {
        if (error.name !== 'AbortError') setState({ status: 'error', data: null, error });
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { ...state, reload };
}
