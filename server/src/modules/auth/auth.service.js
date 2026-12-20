import { UniqueConstraintError } from 'sequelize';
import { AppError } from '../../utils/AppError.js';
import { User, toPublicUser } from '../users/user.model.js';
import {
  MAX_PASSWORD_BYTES,
  hashPassword,
  passwordByteLength,
  verifyAgainstDummy,
  verifyPassword,
} from './password.js';

const invalidCredentials = () => new AppError('UNAUTHENTICATED', 'Email sau parolă greșită');

/** Creează un cont nou. Rolul e mereu `analyst` (F5.1); primul admin vine din seed. */
export async function register({ email, password }) {
  const passwordHash = await hashPassword(password);
  try {
    const user = await User.create({ email, passwordHash, role: 'analyst' });
    await user.reload(); // ia createdAt completat de baza de date
    return toPublicUser(user);
  } catch (err) {
    if (err instanceof UniqueConstraintError) {
      throw new AppError('CONFLICT', 'Există deja un cont cu acest email', [
        { field: 'email', message: 'Emailul este deja folosit' },
      ]);
    }
    throw err;
  }
}

/**
 * Verifică emailul și parola. Pentru email inexistent și pentru parolă greșită, răspunsul și
 * munca făcută sunt aceleași: o comparație bcrypt și același 401 (F5.4).
 */
export async function login({ email, password }) {
  const user = await User.findOne({ where: { email } });

  // Peste 72 de octeți, bcrypt ar compara doar începutul parolei. O astfel de parolă nu poate fi
  // a nimănui (înregistrarea nu o acceptă), deci e respinsă, tot după o comparație.
  const tooLong = passwordByteLength(password) > MAX_PASSWORD_BYTES;

  const matches =
    user && !tooLong
      ? await verifyPassword(password, user.passwordHash)
      : await verifyAgainstDummy(password);

  if (!user || tooLong || !matches) throw invalidCredentials();
  return toPublicUser(user);
}
