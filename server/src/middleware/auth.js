import { SESSION_COOKIE } from '../modules/auth/session.js';
import { readSession } from '../modules/auth/token.js';
import { User } from '../modules/users/user.model.js';
import { AppError } from '../utils/AppError.js';

const unauthenticated = () =>
  new AppError('UNAUTHENTICATED', 'Autentificarea este necesară sau sesiunea a expirat');

/**
 * Cere o sesiune validă. Pune în req.user utilizatorul curent: { id, email, role }.
 *
 * Utilizatorul și rolul se citesc din baza de date la fiecare cerere, nu din token. Astfel un
 * admin retrogradat pierde drepturile la următoarea cerere (F3.8), iar un cont care nu mai
 * există nu mai poate folosi un token vechi.
 */
export async function requireAuth(req, res, next) {
  const userId = readSession(req.cookies?.[SESSION_COOKIE]);
  if (!userId) throw unauthenticated();

  const user = await User.findByPk(userId, { attributes: ['id', 'email', 'role'] });
  if (!user) throw unauthenticated();

  req.user = { id: user.id, email: user.email, role: user.role };
  next();
}

/** Cere unul dintre rolurile date. Se folosește după requireAuth. */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) throw unauthenticated();
    if (!roles.includes(req.user.role)) {
      throw new AppError('FORBIDDEN', 'Nu ai dreptul să execuți această operație');
    }
    next();
  };
}
