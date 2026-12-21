// Funcții comune scripturilor k6 (mix.js și scenarios.js). Rulează în k6, nu în Node.
import http from 'k6/http';
import { Counter } from 'k6/metrics';

export const BASE_URL = __ENV.BASE_URL || 'http://localhost:3300';
const PASSWORD = __ENV.SEED_PASSWORD;

// Coduri de răspuns numărate separat, ca raportul să arate erorile pe cod.
// Submetricile k6 trebuie declarate dinainte, deci lista e fixă; restul ajung la `other`.
const ERROR_STATUSES = [0, 400, 401, 403, 404, 409, 429, 500, 502, 503];
const errorCounters = Object.fromEntries(
  ERROR_STATUSES.map((status) => [status, new Counter(`errors_${status}`)]),
);
const otherErrors = new Counter('errors_other');

/** Numără un răspuns care nu e 2xx, cu tag-urile cererii (op, scenario). */
export function countError(response, tags) {
  if (response.status >= 200 && response.status < 300) return;
  (errorCounters[response.status] ?? otherErrors).add(1, tags);
}

/**
 * Login o dată pentru un cont de test; întoarce antetul Cookie.
 * În producție cookie-ul de sesiune e `Secure`, iar k6 nu l-ar trimite singur prin HTTP local,
 * așa că îl luăm din răspuns și îl punem explicit în fiecare cerere.
 */
export function login(email) {
  if (!PASSWORD) throw new Error('Lipsește SEED_PASSWORD (îl dă run.js).');
  const response = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' }, tags: { op: 'login' } },
  );
  if (response.status !== 200) {
    throw new Error(`Login eșuat pentru ${email}: ${response.status} ${response.body}`);
  }
  const header = response.headers['Set-Cookie'] || '';
  const cookie = header.split(';')[0];
  if (!cookie.startsWith('session='))
    throw new Error('Răspunsul de login nu are cookie de sesiune');
  return cookie;
}

export function params(cookie, tags, extraHeaders = {}) {
  return { headers: { Cookie: cookie, ...extraHeaders }, tags };
}

export function jsonParams(cookie, tags) {
  return params(cookie, tags, { 'Content-Type': 'application/json' });
}

/** Șirul de interogare, fără valorile goale. */
export function query(values) {
  const parts = [];
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === '') continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

export const pick = (items) => items[Math.floor(Math.random() * items.length)];
export const chance = (probability) => Math.random() < probability;

export function parseData(response) {
  try {
    return response.json('data');
  } catch {
    return null;
  }
}
