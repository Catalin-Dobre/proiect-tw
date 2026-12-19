import { env } from '../../config/env.js';
import { sessionMaxAgeMs } from './token.js';

// Cookie-ul de sesiune (docs/security.md):
// - httpOnly: JavaScript-ul din pagină nu îl poate citi, deci nu poate fi furat printr-un XSS;
// - sameSite strict: browserul nu îl trimite la cereri pornite de pe alt site (protecție CSRF);
// - secure în producție: se trimite doar prin HTTPS;
// - path /api: nu pleacă la cererile pentru fișierele frontendului.
export const SESSION_COOKIE = 'session';

const baseOptions = () => ({
  httpOnly: true,
  sameSite: 'strict',
  secure: env.isProduction,
  path: '/api',
});

export function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, { ...baseOptions(), maxAge: sessionMaxAgeMs() });
}

export function clearSessionCookie(res) {
  // Aceleași opțiuni ca la setare, altfel browserul nu șterge cookie-ul.
  res.clearCookie(SESSION_COOKIE, baseOptions());
}
