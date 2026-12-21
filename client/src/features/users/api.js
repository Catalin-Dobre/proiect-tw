import { api } from '../../api/client.js';

// Apelurile zonei de utilizatori. Ambele rute sunt doar pentru admin (verificat pe server).

/** GET /api/users → [{ id, email, role, createdAt }], ordonați după id. */
export const listUsers = (signal) => api('/users', { signal });

/** PATCH /api/users/:id/role → utilizatorul actualizat. */
export const changeRole = (id, role) =>
  api(`/users/${id}/role`, { method: 'PATCH', body: { role } });
