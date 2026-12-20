import { AppError } from './AppError.js';

// Verificarea comună „proprietar sau admin”, pentru orice resursă care are un proprietar
// (analize, seturi de date etc.). Se apelează din serviciu, după ce resursa a fost încărcată.

/**
 * @param {{ id: number, role: string }} user utilizatorul curent (req.user)
 * @param {number} ownerId id-ul proprietarului resursei
 */
export function isOwnerOrAdmin(user, ownerId) {
  return user.role === 'admin' || user.id === ownerId;
}

/** Aruncă 403 dacă utilizatorul nu e nici proprietarul, nici admin. */
export function assertOwnerOrAdmin(user, ownerId) {
  if (!isOwnerOrAdmin(user, ownerId)) {
    throw new AppError('FORBIDDEN', 'Nu ai dreptul să faci această operație pe resursa altcuiva');
  }
}
