import { api } from '../../api/client.js';

// Apelurile cozii de revizuire. Folosesc doar endpointurile existente din M2.

/** GET /api/analyses → adminul primește toate analizele, în orice stare. */
export const listAnalyses = (signal) => api('/analyses', { signal });

/** GET /api/users → pentru emailul proprietarului fiecărei analize. */
export const listUsers = (signal) => api('/users', { signal });

/** GET /api/datasets → pentru numele setului de date al fiecărei analize. */
export const listDatasets = (signal) => api('/datasets', { signal });

/**
 * POST /api/analyses/:id/transitions cu { action, version, comment? }.
 * `version` e cea văzută de admin: dacă analiza s-a schimbat între timp, serverul răspunde 409.
 */
export const transition = (id, { action, version, comment }) =>
  api(`/analyses/${id}/transitions`, {
    method: 'POST',
    body: comment === undefined ? { action, version } : { action, version, comment },
  });
