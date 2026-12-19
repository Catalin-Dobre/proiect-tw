import { AppError } from '../../utils/AppError.js';
import { User, toPublicUser } from './user.model.js';

/** GET /api/users: toți utilizatorii, fără parole (F3.6). */
export async function listUsers() {
  const users = await User.findAll({ order: [['id', 'ASC']] });
  return users.map(toPublicUser);
}

/**
 * PATCH /api/users/:id/role. Doar pentru admin (verificat în rută).
 *
 * Un admin nu își poate schimba propriul rol (F3.7). Așa, ultimul admin nu se poate retrograda
 * singur și există mereu cel puțin un admin (invarianta I4).
 */
export async function changeRole(actor, userId, role) {
  if (actor.id === userId) {
    throw new AppError('CONFLICT', 'Nu îți poți schimba propriul rol');
  }

  const user = await User.findByPk(userId);
  if (!user) throw new AppError('NOT_FOUND', 'Utilizatorul nu există');

  if (user.role !== role) {
    user.role = role;
    await user.save();
  }
  return toPublicUser(user);
}
