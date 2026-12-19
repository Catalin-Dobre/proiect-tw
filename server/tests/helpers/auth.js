import request from 'supertest';
import { hashPassword } from '../../src/modules/auth/password.js';
import { User } from '../../src/modules/users/user.model.js';

// Helperi pentru testele care au nevoie de utilizatori autentificați.

export const DEFAULT_PASSWORD = 'parola-de-test-1';

/** Creează direct în baza de date un utilizator cu rolul dat. */
export async function createUser(email, role = 'analyst', password = DEFAULT_PASSWORD) {
  const user = await User.create({ email, role, passwordHash: await hashPassword(password) });
  return { id: user.id, email, role, password };
}

/**
 * Întoarce un agent Supertest autentificat: păstrează cookie-ul de sesiune între cereri,
 * ca un browser.
 */
export async function loginAs(app, user) {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/login')
    .send({ email: user.email, password: user.password });
  if (res.status !== 200) throw new Error(`Login eșuat pentru ${user.email}: ${res.status}`);
  return agent;
}
