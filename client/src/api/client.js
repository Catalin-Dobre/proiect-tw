// Singurul loc din client care face cereri HTTP către server.
// Serverul răspunde cu { data } la succes și cu { error: { code, message, details } } la eroare.

export class ApiError extends Error {
  constructor({ status, code, message, details }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details ?? [];
  }
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Cookie-ul httpOnly de sesiune se trimite automat pe aceeași origine.
      credentials: 'include',
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Serverul nu răspunde' });
  }

  if (response.status === 204) return null;

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    // Corp gol sau care nu e JSON: tratat mai jos.
  }

  if (!response.ok) {
    const error = payload?.error;
    throw new ApiError({
      status: response.status,
      code: error?.code ?? 'UNKNOWN_ERROR',
      message: error?.message ?? 'Eroare necunoscută',
      details: error?.details,
    });
  }
  return payload?.data ?? null;
}

export const getHealth = (signal) => api('/health', { signal });
