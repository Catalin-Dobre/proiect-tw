// Conturi de test pentru dezvoltare și demonstrație: un admin și doi analiști.
// Parola comună vine din SEED_PASSWORD (.env), nu din cod.
// Înregistrarea prin API creează doar analiști, deci adminul inițial vine de aici.
import { env } from '../src/config/env.js';
import { hashPassword } from '../src/modules/auth/password.js';

export const DEMO_USERS = Object.freeze([
  { email: 'admin@example.com', role: 'admin' },
  { email: 'ana@example.com', role: 'analyst' },
  { email: 'bob@example.com', role: 'analyst' },
]);

export async function up(queryInterface) {
  if (env.isProduction) {
    throw new Error('Conturile de test nu se creează în producție.');
  }
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error('Setați SEED_PASSWORD în .env (minimum 8 caractere).');
  }

  const passwordHash = await hashPassword(password);
  // ignoreDuplicates: seed-ul se poate rula de mai multe ori fără erori.
  await queryInterface.bulkInsert(
    'users',
    DEMO_USERS.map((user) => ({ ...user, passwordHash })),
    { ignoreDuplicates: true },
  );
}

export async function down(queryInterface) {
  await queryInterface.bulkDelete('users', { email: DEMO_USERS.map((user) => user.email) });
}
