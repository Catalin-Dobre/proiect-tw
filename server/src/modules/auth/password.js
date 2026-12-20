import bcrypt from 'bcryptjs';
import { env } from '../../config/env.js';

// bcrypt folosește doar primii 72 de octeți ai parolei. Limităm parola la această lungime, ca
// două parole diferite să nu ajungă la același hash (docs/requirements.md, F5.3).
export const MAX_PASSWORD_BYTES = 72;

export const passwordByteLength = (password) => Buffer.byteLength(password, 'utf8');

export function hashPassword(password) {
  return bcrypt.hash(password, env.bcryptRounds);
}

export function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

// Hash fără parolă cunoscută, folosit când emailul nu există. Login-ul face oricum o comparație
// bcrypt, ca durata răspunsului să nu arate dacă un cont există (F5.4).
const DUMMY_HASH = bcrypt.hashSync('parola-care-nu-apartine-nimanui', env.bcryptRounds);

export function verifyAgainstDummy(password) {
  return bcrypt.compare(password, DUMMY_HASH);
}
