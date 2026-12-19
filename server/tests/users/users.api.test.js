import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/config/database.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { migrateDown, migrateUp } from '../helpers/database.js';

// Teste de integrare pentru /api/users (doar admin). Criteriile F3.x din docs/requirements.md.

let app;
let admin;
let ana;
let bob;

beforeAll(migrateUp);
afterAll(migrateDown);

beforeEach(async () => {
  await sequelize.query('DELETE FROM users');
  app = createApp();
  admin = await createUser('admin@example.com', 'admin');
  ana = await createUser('ana@example.com');
  bob = await createUser('bob@example.com');
});

describe('GET /api/users', () => {
  it('întoarce utilizatorii adminului, fără parole sau hash-uri (F3.6)', async () => {
    const res = await (await loginAs(app, admin)).get('/api/users');

    expect(res.status).toBe(200);
    expect(res.body.data.map((u) => u.email)).toEqual([
      'admin@example.com',
      'ana@example.com',
      'bob@example.com',
    ]);
    for (const user of res.body.data) {
      expect(Object.keys(user).sort()).toEqual(['createdAt', 'email', 'id', 'role']);
    }
    expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);
  });

  it('răspunde 403 unui analist și 401 fără sesiune (F3.1)', async () => {
    expect((await (await loginAs(app, ana)).get('/api/users')).status).toBe(403);
    expect((await request(app).get('/api/users')).status).toBe(401);
  });
});

describe('PATCH /api/users/:id/role', () => {
  const setRole = (agent, id, body) => agent.patch(`/api/users/${id}/role`).send(body);

  it('adminul schimbă rolul unui utilizator', async () => {
    const res = await setRole(await loginAs(app, admin), ana.id, { role: 'admin' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: ana.id, role: 'admin' });
  });

  it('un analist nu poate schimba roluri, nici pe al lui (F3.1)', async () => {
    const agent = await loginAs(app, ana);

    expect((await setRole(agent, ana.id, { role: 'admin' })).status).toBe(403);
    expect((await setRole(agent, bob.id, { role: 'admin' })).status).toBe(403);
    const [[row]] = await sequelize.query('SELECT role FROM users WHERE id = ?', {
      replacements: [ana.id],
    });
    expect(row.role).toBe('analyst');
  });

  it('un admin nu își poate schimba propriul rol, deci rămâne mereu un admin (F3.7, I4)', async () => {
    const res = await setRole(await loginAs(app, admin), admin.id, { role: 'analyst' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    const [[{ admins }]] = await sequelize.query(
      "SELECT COUNT(*) AS admins FROM users WHERE role = 'admin'",
    );
    expect(admins).toBe(1);
  });

  it('un admin retrogradat pierde drepturile la următoarea cerere, cu aceeași sesiune (F3.8)', async () => {
    const promoted = await createUser('carol@example.com', 'admin');
    const carol = await loginAs(app, promoted);
    expect((await carol.get('/api/users')).status).toBe(200);

    await setRole(await loginAs(app, admin), promoted.id, { role: 'analyst' });

    expect((await carol.get('/api/users')).status).toBe(403);
    expect((await carol.get('/api/auth/me')).body.data.role).toBe('analyst');
  });

  it.each([
    ['rol necunoscut', 'ana', { role: 'root' }, 400],
    ['corp gol', 'ana', {}, 400],
    ['câmp în plus', 'ana', { role: 'admin', email: 'x@example.com' }, 400],
    ['id invalid', 'abc', { role: 'admin' }, 400],
    ['id negativ', '-1', { role: 'admin' }, 400],
    ['utilizator inexistent', '999999', { role: 'admin' }, 404],
  ])('%s → %i (F3.9)', async (_, id, body, status) => {
    const target = id === 'ana' ? ana.id : id;
    const res = await setRole(await loginAs(app, admin), target, body);

    expect(res.status).toBe(status);
  });
});
