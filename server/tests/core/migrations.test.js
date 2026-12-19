import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sequelize } from '../../src/config/database.js';
import { down, up } from '../../migrations/20261219090000-create-users.js';

// Verifică migrarea users pe baza de date din memorie, inclusiv constrângerile.
describe('migrarea users', () => {
  const qi = sequelize.getQueryInterface();
  const insert = (email, role = 'analyst') =>
    sequelize.query('INSERT INTO users (email, passwordHash, role) VALUES (?, ?, ?)', {
      replacements: [email, 'hash', role],
    });

  beforeAll(async () => {
    await up(qi);
  });

  afterAll(async () => {
    await down(qi);
  });

  it('creează tabela cu rolul implicit analyst', async () => {
    await sequelize.query('INSERT INTO users (email, passwordHash) VALUES (?, ?)', {
      replacements: ['ana@example.com', 'hash'],
    });
    const [rows] = await sequelize.query('SELECT role, createdAt FROM users WHERE email = ?', {
      replacements: ['ana@example.com'],
    });

    expect(rows[0].role).toBe('analyst');
    expect(rows[0].createdAt).toBeTruthy();
  });

  // Sequelize împachetează eroarea SQLite; mesajul original e în err.original.
  const sqliteError = (pattern) => ({ original: expect.objectContaining({ message: pattern }) });

  it('respinge un email duplicat, indiferent de majuscule', async () => {
    await insert('ion@example.com');
    await expect(insert('ION@example.com')).rejects.toMatchObject(
      sqliteError(expect.stringMatching(/UNIQUE constraint failed: users\.email/)),
    );
  });

  it('respinge un rol care nu e analyst sau admin', async () => {
    await expect(insert('x@example.com', 'root')).rejects.toMatchObject(
      sqliteError(expect.stringMatching(/CHECK constraint failed/)),
    );
  });

  it('are cheile străine activate în SQLite', async () => {
    const [row] = await sequelize.query('PRAGMA foreign_keys', { type: 'SELECT' });
    expect(row.foreign_keys).toBe(1);
  });
});
