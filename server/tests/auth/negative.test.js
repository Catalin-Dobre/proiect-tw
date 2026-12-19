import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/config/database.js';
import { env } from '../../src/config/env.js';
import { signSession } from '../../src/modules/auth/token.js';
import { User, toPublicUser } from '../../src/modules/users/user.model.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { migrateDown, migrateUp } from '../helpers/database.js';

// Teste negative suplimentare pentru autentificare, sesiune și utilizatori: intrări ciudate,
// sesiuni invalide și erori interne care nu trebuie să scape detalii.

let app;

beforeAll(migrateUp);
afterAll(migrateDown);

beforeEach(async () => {
  await sequelize.query('DELETE FROM users');
  app = createApp();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const withSession = (token) => request(app).get('/api/auth/me').set('Cookie', `session=${token}`);

describe('sesiuni invalide → 401', () => {
  it('token expirat', async () => {
    const ana = await createUser('ana@example.com');
    const expired = jwt.sign({ exp: Math.floor(Date.now() / 1000) - 1 }, env.jwtSecret, {
      subject: String(ana.id),
    });

    const res = await withSession(expired);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('token valid pentru un id care nu există', async () => {
    expect((await withSession(signSession(999999))).status).toBe(401);
  });

  it('token cu rolul admin adăugat de mână în conținut', async () => {
    // Rolul din token e ignorat: se citește din baza de date.
    const ana = await createUser('ana@example.com');
    const forged = jwt.sign({ role: 'admin' }, env.jwtSecret, { subject: String(ana.id) });

    const res = await request(app).get('/api/users').set('Cookie', `session=${forged}`);

    expect(res.status).toBe(403);
  });

  it('cookie gol sau cu alt nume', async () => {
    expect((await withSession('')).status).toBe(401);
    const other = request(app)
      .get('/api/auth/me')
      .set('Cookie', `token=${signSession(1)}`);
    expect((await other).status).toBe(401);
  });

  it('token trimis în header Authorization în loc de cookie', async () => {
    const ana = await createUser('ana@example.com');
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signSession(ana.id)}`);

    expect(res.status).toBe(401);
  });
});

describe('intrări neobișnuite la înregistrare și login → 400', () => {
  const register = (body) => request(app).post('/api/auth/register').send(body);

  it.each([
    ['email cu text de tip SQL', { email: "' OR 1=1 --", password: 'parola-ok-1' }],
    ['email prea lung', { email: `${'a'.repeat(250)}@x.ro`, password: 'parola-ok-1' }],
    ['email număr', { email: 12345, password: 'parola-ok-1' }],
    ['parolă număr', { email: 'a@example.com', password: 12345678 }],
    ['parolă null', { email: 'a@example.com', password: null }],
    ['corp listă', [{ email: 'a@example.com', password: 'parola-ok-1' }]],
  ])('%s', async (_, body) => {
    const res = await register(body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('câmpul __proto__ e respins, nu ajunge în obiect', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"email":"a@example.com","password":"parola-ok-1","__proto__":{"role":"admin"}}');

    expect(res.status).toBe(400);
    const [rows] = await sequelize.query('SELECT * FROM users');
    expect(rows).toHaveLength(0);
  });

  it('corp trimis ca text, nu ca JSON', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'text/plain')
      .send('email=a@example.com&password=x');

    expect(res.status).toBe(400);
  });

  it('textul de tip SQL ca parolă e tratat ca orice parolă greșită', async () => {
    const ana = await createUser('ana@example.com');
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: ana.email, password: "' OR '1'='1" });

    expect(res.status).toBe(401);
  });
});

describe('roluri: cazuri limită', () => {
  it('rolul cu majuscule nu e acceptat', async () => {
    const admin = await createUser('admin@example.com', 'admin');
    const ana = await createUser('ana@example.com');

    const res = await (
      await loginAs(app, admin)
    )
      .patch(`/api/users/${ana.id}/role`)
      .send({ role: 'ADMIN' });

    expect(res.status).toBe(400);
  });

  it('schimbarea la același rol reușește fără să modifice nimic', async () => {
    const admin = await createUser('admin@example.com', 'admin');
    const ana = await createUser('ana@example.com');
    const save = vi.spyOn(User.prototype, 'save');

    const res = await (
      await loginAs(app, admin)
    )
      .patch(`/api/users/${ana.id}/role`)
      .send({ role: 'analyst' });

    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('analyst');
    expect(save).not.toHaveBeenCalled();
  });

  it('o metodă nesuportată pe o rută existentă → 404 în formatul comun', async () => {
    const admin = await createUser('admin@example.com', 'admin');

    const res = await (await loginAs(app, admin)).delete('/api/users');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('erori interne', () => {
  it('o eroare a bazei de date la înregistrare → 500 fără detalii interne', async () => {
    vi.spyOn(User, 'create').mockRejectedValueOnce(
      new Error('SQLITE_IOERR: disk I/O error at D:/secret/app.sqlite'),
    );

    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'a@example.com', password: 'parola-ok-1' });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Eroare internă a serverului' },
    });
  });

  it('în afara testelor, detaliile erorii ajung doar în logul serverului', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(User, 'create').mockRejectedValueOnce(new Error('detaliu intern'));

    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'a@example.com', password: 'parola-ok-1' });

    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('detaliu intern');
    expect(log).toHaveBeenCalledWith(
      '[POST /api/auth/register]',
      expect.objectContaining({ message: 'detaliu intern' }),
    );
    // Parola din cerere nu ajunge în log.
    expect(JSON.stringify(log.mock.calls)).not.toContain('parola-ok-1');
  });
});

describe('toPublicUser', () => {
  it('scoate parola și hash-ul și dintr-un obiect simplu', () => {
    const user = toPublicUser({
      id: 1,
      email: 'a@example.com',
      role: 'analyst',
      createdAt: '2026-12-19 10:00:00',
      passwordHash: '$2b$12$abc',
      password: 'x',
    });

    expect(user).toEqual({
      id: 1,
      email: 'a@example.com',
      role: 'analyst',
      createdAt: '2026-12-19 10:00:00',
    });
  });
});
