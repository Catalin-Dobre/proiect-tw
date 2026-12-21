import { api } from '../../api/client.js';

// Apelurile zonei de autentificare. Deconectarea și „cine sunt” le face cadrul (app/AuthProvider).

/** POST /api/auth/login → utilizatorul { id, email, role, createdAt }; sesiunea vine în cookie. */
export const login = ({ email, password }, signal) =>
  api('/auth/login', { method: 'POST', body: { email: email.trim(), password }, signal });

/** POST /api/auth/register → contul nou (mereu analist). Nu autentifică. */
export const register = ({ email, password }, signal) =>
  api('/auth/register', { method: 'POST', body: { email: email.trim(), password }, signal });
