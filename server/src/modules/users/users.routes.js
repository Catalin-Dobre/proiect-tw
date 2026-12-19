import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ROLES } from './user.model.js';
import { changeRole, listUsers } from './users.service.js';

const idParams = z.strictObject({
  id: z.coerce
    .number({ error: 'Id invalid' })
    .int('Id invalid')
    .positive('Id invalid')
    .max(Number.MAX_SAFE_INTEGER, 'Id invalid'),
});

const roleBody = z.strictObject({
  role: z.enum(ROLES, { error: `Rolul trebuie să fie unul dintre: ${ROLES.join(', ')}` }),
});

export const usersRouter = Router();

// Toate rutele de utilizatori sunt doar pentru admin.
usersRouter.use(requireAuth, requireRole('admin'));

usersRouter.get('/', async (req, res) => {
  res.json({ data: await listUsers() });
});

usersRouter.patch(
  '/:id/role',
  validate(idParams, 'params'),
  validate(roleBody),
  async (req, res) => {
    const user = await changeRole(req.user, req.validatedParams.id, req.body.role);
    res.json({ data: user });
  },
);
