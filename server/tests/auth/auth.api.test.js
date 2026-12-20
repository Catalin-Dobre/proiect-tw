import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/config/database.js';
import { LOGIN_RATE_LIMIT } from '../../src/modules/auth/auth.routes.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { migrateDown, migrateUp } from '../helpers/database.js';

// Teste de integrare pentru /api/auth: API + baza de date reală (în memorie).
// Criteriile F5.x sunt din docs/requirements.md.

let app;

beforeAll(migrateUp);
afterAll(migrateDown);

beforeEach(async () => {
  await sequelize.query('DELETE FROM users');
  app = createApp(); // aplicație nouă = limitator de login nou
});

const register = (body) => request(app).post('/api/auth/register').send(body);
const login = (body) => request(app).post('/api/auth/login').send(body);
const sessionCookie = (res) => res.headers['set-cookie']?.find((c) => c.startsWith('session='));

describe('POST /api/auth/register', () => {
  it('creează un analist, fără parolă în răspuns (F5.1)', async () => {
    const res = await register({ email: '  Ana@Example.COM ', password: 'parola-ana-1' });

    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({
      id: expect.any(Number),
      email: 'ana@example.com',
      role: 'analyst',
      createdAt: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toMatch(/parola-ana-1|passwordHash|\$2[aby]\$/);
  });

  it('salvează doar hash-ul bcrypt (F5.3)', async () => {
    await register({ email: 'ana@example.com', password: 'parola-ana-1' });
    const [[row]] = await sequelize.query('SELECT passwordHash FROM users');

    expect(row.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(row.passwordHash).not.toContain('parola-ana-1');
  });

  it('nu permite alegerea rolului: câmpul role → 400 (F5.1)', async () => {
    const res = await register({ email: 'x@example.com', password: 'parola-x-123', role: 'admin' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const [rows] = await sequelize.query('SELECT * FROM users');
    expect(rows).toHaveLength(0);
  });

  it('respinge un email deja folosit, indiferent de majuscule (F5.2)', async () => {
    await register({ email: 'ana@example.com', password: 'parola-ana-1' });
    const res = await register({ email: 'ANA@example.com', password: 'alta-parola-1' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it.each([
    ['email invalid', { email: 'nu-e-email', password: 'parola-ok-1' }, 'email'],
    ['parolă prea scurtă', { email: 'a@example.com', password: 'scurta' }, 'password'],
    ['parolă peste 72 de octeți', { email: 'a@example.com', password: 'ș'.repeat(37) }, 'password'],
    ['email lipsă', { password: 'parola-ok-1' }, 'email'],
  ])('respinge %s cu 400 (F5.2, F5.3)', async (_, body, field) => {
    const res = await register(body);

    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual(expect.objectContaining({ field }));
  });

  it('acceptă o parolă de exact 72 de octeți', async () => {
    const res = await register({ email: 'a@example.com', password: 'ș'.repeat(36) });
    expect(res.status).toBe(201);
  });

  it('respinge o cerere fără corp JSON', async () => {
    const res = await request(app).post('/api/auth/register');
    expect(res.status).toBe(400);
  });
});

describe('POST /api/auth/login', () => {
  let ana;
  beforeEach(async () => {
    ana = await createUser('ana@example.com');
  });

  it('deschide o sesiune într-un cookie httpOnly, SameSite=Strict (F5.6)', async () => {
    const res = await login({ email: 'Ana@example.com', password: ana.password });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: ana.id, email: 'ana@example.com', role: 'analyst' });
    const cookie = sessionCookie(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api/i);
    expect(cookie).toMatch(/Max-Age=\d+/i);
    // În teste nu e producție, deci fără Secure (se testează local, pe HTTP).
    expect(cookie).not.toMatch(/Secure/i);
  });

  it('dă același răspuns pentru parolă greșită și pentru email inexistent (F5.4)', async () => {
    const wrongPassword = await login({ email: ana.email, password: 'parola-gresita' });
    const unknownEmail = await login({ email: 'nimeni@example.com', password: 'parola-gresita' });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(sessionCookie(wrongPassword)).toBeUndefined();
  });

  describe('face aceeași muncă pe toate căile, ca durata să nu arate ce conturi există (F5.4)', () => {
    // La costul bcrypt din aplicație (12), o comparație durează ~200 ms. Dacă emailul inexistent
    // ar sări peste ea, ar răspunde instant. În teste costul e 4 (~1 ms), deci diferența nu se
    // poate măsura fiabil: verificăm direct că fiecare cale face exact o comparație bcrypt.
    let compare;
    beforeEach(() => {
      compare = vi.spyOn(bcrypt, 'compare');
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it.each([
      ['parolă corectă', () => ({ email: ana.email, password: ana.password }), 200],
      ['parolă greșită', () => ({ email: ana.email, password: 'parola-gresita' }), 401],
      ['email inexistent', () => ({ email: 'nimeni@example.com', password: 'parola-x' }), 401],
      ['parolă peste 72 de octeți', () => ({ email: ana.email, password: 'x'.repeat(100) }), 401],
    ])('%s → o singură comparație bcrypt', async (_, body, status) => {
      expect((await login(body())).status).toBe(status);
      expect(compare).toHaveBeenCalledTimes(1);
    });
  });

  it('nu acceptă o parolă care doar începe cu parola corectă de 72 de octeți', async () => {
    // bcrypt compară doar primii 72 de octeți: fără verificarea lungimii, și această parolă
    // ar fi fost acceptată.
    const longUser = await createUser('lung@example.com', 'analyst', 'a'.repeat(72));

    expect((await login({ email: longUser.email, password: 'a'.repeat(72) })).status).toBe(200);
    expect((await login({ email: longUser.email, password: `${'a'.repeat(72)}XYZ` })).status).toBe(
      401,
    );
  });

  it(`blochează cu 429 după ${LOGIN_RATE_LIMIT.limit} încercări eșuate (F5.5)`, async () => {
    for (let i = 0; i < LOGIN_RATE_LIMIT.limit; i++) {
      expect((await login({ email: ana.email, password: 'gresit' })).status).toBe(401);
    }
    const blocked = await login({ email: ana.email, password: ana.password });

    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  it('nu numără autentificările reușite în limită', async () => {
    for (let i = 0; i < LOGIN_RATE_LIMIT.limit + 2; i++) {
      expect((await login({ email: ana.email, password: ana.password })).status).toBe(200);
    }
  });

  it('respinge câmpuri lipsă sau în plus cu 400', async () => {
    expect((await login({ email: ana.email })).status).toBe(400);
    expect((await login({ email: ana.email, password: 'x', remember: true })).status).toBe(400);
  });
});

describe('GET /api/auth/me și POST /api/auth/logout', () => {
  it('întoarce utilizatorul curent cu o sesiune validă (F5.7)', async () => {
    const ana = await createUser('ana@example.com');
    const agent = await loginAs(app, ana);

    const res = await agent.get('/api/auth/me');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: ana.id, email: ana.email, role: 'analyst' });
  });

  it('răspunde 401 fără sesiune sau cu un cookie falsificat (F5.7)', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);

    const forged = await request(app)
      .get('/api/auth/me')
      .set('Cookie', 'session=eyJhbGciOiJub25lIn0.e30.');
    expect(forged.status).toBe(401);
    expect(forged.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('după deconectare, cererile următoare primesc 401 (F5.8)', async () => {
    const agent = await loginAs(app, await createUser('ana@example.com'));

    const res = await agent.post('/api/auth/logout');
    expect(res.status).toBe(204);
    expect(sessionCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/i);

    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('deconectarea funcționează și fără sesiune', async () => {
    expect((await request(app).post('/api/auth/logout')).status).toBe(204);
  });

  it('un token al unui cont șters nu mai e acceptat', async () => {
    const ana = await createUser('ana@example.com');
    const agent = await loginAs(app, ana);
    await sequelize.query('DELETE FROM users WHERE id = ?', { replacements: [ana.id] });

    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });
});
