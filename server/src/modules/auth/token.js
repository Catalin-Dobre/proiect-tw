import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';

// Tokenul de sesiune conține doar id-ul utilizatorului (`sub`). Rolul NU se pune în token:
// se citește din baza de date la fiecare cerere, ca o schimbare de rol să aibă efect imediat
// (docs/requirements.md, F3.8).
const ALGORITHM = 'HS256';

export const sessionMaxAgeMs = () => env.sessionHours * 60 * 60 * 1000;

export function signSession(userId) {
  return jwt.sign({}, env.jwtSecret, {
    algorithm: ALGORITHM,
    subject: String(userId),
    expiresIn: `${env.sessionHours}h`,
  });
}

/** Întoarce id-ul utilizatorului din token sau null dacă tokenul e invalid ori expirat. */
export function readSession(token) {
  try {
    const payload = jwt.verify(token, env.jwtSecret, { algorithms: [ALGORITHM] });
    const userId = Number(payload.sub);
    return Number.isInteger(userId) && userId > 0 ? userId : null;
  } catch {
    return null;
  }
}
