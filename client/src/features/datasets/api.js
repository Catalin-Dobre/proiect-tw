// Apelurile zonei de seturi de date. Toate trec prin api() din src/api/client.js,
// cu excepția exportului: răspunsul lui este CSV, nu JSON.
import { ApiError, api } from '../../api/client.js';
import { toSearch } from './query.js';

export const listDatasets = (signal) => api('/datasets', { signal });

export const getDataset = (id, signal) => api(`/datasets/${id}`, { signal });

export const createDataset = (body) => api('/datasets', { method: 'POST', body });

export const updateDataset = (id, body) => api(`/datasets/${id}`, { method: 'PATCH', body });

export const deleteDataset = (id) => api(`/datasets/${id}`, { method: 'DELETE' });

/**
 * O pagină de înregistrări. api() întoarce doar `data`, iar aici e nevoie și de `page`,
 * deci cererea se face cu fetchJson, care păstrează tot răspunsul.
 */
export const listRecords = (id, { filters, sort, limit, cursor }, signal) =>
  fetchJson(`/datasets/${id}/records${toSearch({ ...filters, sort, limit, cursor })}`, signal);

export const aggregate = (id, { filters, groupBy, metric }, signal) =>
  api(`/datasets/${id}/aggregate${toSearch({ ...filters, groupBy, metric })}`, { signal });

export const exportUrl = (id, { filters, sort, currency }) =>
  `/api/datasets/${id}/export.csv${toSearch({ ...filters, sort, currency })}`;

/**
 * Descarcă exportul ca Blob. Cererea se face cu fetch, nu cu un link simplu, ca o eroare
 * (de exemplu 502 când serviciul de cursuri nu răspunde) să poată fi afișată în pagină.
 * Serverul trimite eroarea înainte de primul rând, deci un răspuns 200 este fișierul întreg.
 */
export async function downloadExport(id, params, signal) {
  const response = await request(exportUrl(id, params), signal);
  if (!response.ok) throw await toApiError(response);
  return response.blob();
}

// ---------------------------------------------------------------------------------------------

async function fetchJson(path, signal) {
  const response = await request(`/api${path}`, signal);
  if (!response.ok) throw await toApiError(response);
  return response.json();
}

async function request(url, signal) {
  try {
    return await fetch(url, { credentials: 'include', signal });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Serverul nu răspunde' });
  }
}

// Același format de eroare ca în api(): { error: { code, message, details } }.
async function toApiError(response) {
  let error = null;
  try {
    error = (await response.json())?.error ?? null;
  } catch {
    // Corp gol sau care nu e JSON.
  }
  return new ApiError({
    status: response.status,
    code: error?.code ?? 'UNKNOWN_ERROR',
    message: error?.message ?? 'Eroare necunoscută',
    details: error?.details,
  });
}
