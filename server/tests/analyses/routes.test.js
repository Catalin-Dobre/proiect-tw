import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sequelize } from '../../src/config/database.js';
import { errorHandler, notFound } from '../../src/middleware/errorHandler.js';
import { analysesRouter } from '../../src/modules/analyses/analyses.routes.js';
import { createSchema, dropSchema, insertDataset, insertUser } from './helpers/schema.js';

// Teste HTTP pentru rutele de analize. Autentificarea reală e a lui Catalin și nu există încă în repo,
// așa că aici o simulăm: antetul "x-test-user" are forma "id:rol" și se transformă în req.user.
function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get('x-test-user');
    if (header) {
      const [id, role] = header.split(':');
      req.user = { id: Number(id), role };
    }
    next();
  });
  app.use('/api/analyses', analysesRouter);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

const app = buildApp();
const CONFIG = { groupBy: 'month', metric: 'revenue', chartType: 'bar' };

let ana;
let bob;
let admin;
let datasetId;

const as = (user) => `${user.id}:${user.role}`;
const call = (method, path, user, body) => {
  const req = request(app)[method](path);
  if (user) req.set('x-test-user', as(user));
  return body === undefined ? req : req.send(body);
};
const make = async (user = ana, name = 'Raport') =>
  (await call('post', '/api/analyses', user, { name, datasetId, config: CONFIG })).body.data;
const act = (user, analysis, action, comment) =>
  call('post', `/api/analyses/${analysis.id}/transitions`, user, {
    action,
    version: analysis.version,
    comment,
  });

beforeAll(async () => {
  await createSchema();
});
afterAll(async () => {
  await dropSchema();
});
beforeEach(async () => {
  await sequelize.query('DELETE FROM analyses');
  await sequelize.query('DELETE FROM datasets');
  await sequelize.query('DELETE FROM users');
  ana = { id: await insertUser('ana@example.com'), role: 'analyst' };
  bob = { id: await insertUser('bob@example.com'), role: 'analyst' };
  admin = { id: await insertUser('admin@example.com', 'admin'), role: 'admin' };
  datasetId = await insertDataset('Vânzări 2026', admin.id);
});

describe('autentificare', () => {
  it.each([
    ['get', '/api/analyses'],
    ['post', '/api/analyses'],
    ['get', '/api/analyses/1'],
    ['patch', '/api/analyses/1'],
    ['delete', '/api/analyses/1'],
    ['post', '/api/analyses/1/transitions'],
    ['get', '/api/analyses/1/history'],
  ])('%s %s fără utilizator răspunde 401', async (method, path) => {
    const res = await call(
      method,
      path,
      null,
      method === 'get' || method === 'delete' ? undefined : {},
    );

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('un rol necunoscut este tratat ca neautentificat', async () => {
    const res = await request(app).get('/api/analyses').set('x-test-user', `${ana.id}:hacker`);

    expect(res.status).toBe(401);
  });
});

describe('POST /api/analyses', () => {
  it('răspunde 201 cu analiza creată', async () => {
    const res = await call('post', '/api/analyses', ana, {
      name: 'Raport',
      datasetId,
      config: CONFIG,
    });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      ownerId: ana.id,
      name: 'Raport',
      status: 'DRAFT',
      version: 1,
    });
  });

  it('răspunde 400 cu detaliile fiecărui câmp greșit', async () => {
    const res = await call('post', '/api/analyses', ana, {
      name: '',
      datasetId,
      config: { groupBy: 'x' },
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.length).toBeGreaterThan(1);
  });

  it('răspunde 400 la JSON invalid', async () => {
    const res = await request(app)
      .post('/api/analyses')
      .set('x-test-user', as(ana))
      .set('Content-Type', 'application/json')
      .send('{nu e json');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('răspunde 409 la nume duplicat pentru același utilizator', async () => {
    await make();
    const res = await call('post', '/api/analyses', ana, {
      name: 'Raport',
      datasetId,
      config: CONFIG,
    });

    expect(res.status).toBe(409);
  });
});

describe('GET /api/analyses', () => {
  it('întoarce propriile analize și pe cele PUBLISHED ale altora', async () => {
    await make(ana, 'A1');
    const b2 = await make(bob, 'B-draft');
    const b3 = await make(bob, 'B-publicat');
    const submitted = (await act(bob, b3, 'submit')).body.data;
    await act(admin, submitted, 'publish');

    const res = await call('get', '/api/analyses', ana);

    expect(res.status).toBe(200);
    expect(res.body.data.map((a) => a.name).sort()).toEqual(['A1', 'B-publicat']);
    expect(res.body.data.map((a) => a.id)).not.toContain(b2.id);
  });

  it('adminul le vede pe toate', async () => {
    await make(ana, 'A1');
    await make(bob, 'B1');

    const res = await call('get', '/api/analyses', admin);

    expect(res.body.data).toHaveLength(2);
  });
});

describe('GET /api/analyses/:id', () => {
  it('proprietarul o vede (200)', async () => {
    const a = await make();
    const res = await call('get', `/api/analyses/${a.id}`, ana);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(a.id);
  });

  it('analiza altcuiva, nepublicată, dă 404', async () => {
    const a = await make();
    const res = await call('get', `/api/analyses/${a.id}`, bob);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('id care nu e număr dă 400, nu 500', async () => {
    const res = await call('get', '/api/analyses/abc', ana);

    expect(res.status).toBe(400);
  });

  it('id inexistent dă 404', async () => {
    const res = await call('get', '/api/analyses/999999', ana);

    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/analyses/:id', () => {
  it('modifică numele și crește versiunea', async () => {
    const a = await make();
    const res = await call('patch', `/api/analyses/${a.id}`, ana, { version: 1, name: 'Nou' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Nou', version: 2 });
  });

  it('versiune veche → 409', async () => {
    const a = await make();
    await call('patch', `/api/analyses/${a.id}`, ana, { version: 1, name: 'Unu' });
    const res = await call('patch', `/api/analyses/${a.id}`, ana, { version: 1, name: 'Doi' });

    expect(res.status).toBe(409);
  });

  it('alt utilizator, analiză PUBLISHED → 403', async () => {
    const a = await make();
    const submitted = (await act(ana, a, 'submit')).body.data;
    await act(admin, submitted, 'publish');

    const res = await call('patch', `/api/analyses/${a.id}`, bob, { version: 3, name: 'Furat' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('analiză trimisă (nu mai e DRAFT) → 409', async () => {
    const a = await make();
    const submitted = (await act(ana, a, 'submit')).body.data;

    const res = await call('patch', `/api/analyses/${a.id}`, ana, {
      version: submitted.version,
      name: 'Prea târziu',
    });

    expect(res.status).toBe(409);
  });

  it('câmp necunoscut → 400', async () => {
    const a = await make();
    const res = await call('patch', `/api/analyses/${a.id}`, ana, { version: 1, ownerId: bob.id });

    expect(res.status).toBe(400);
  });
});

describe('DELETE /api/analyses/:id', () => {
  it('șterge un DRAFT: 204 fără conținut, apoi 404', async () => {
    const a = await make();
    const res = await call('delete', `/api/analyses/${a.id}`, ana);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect((await call('get', `/api/analyses/${a.id}`, ana)).status).toBe(404);
  });

  it('nu șterge o analiză PUBLISHED (409)', async () => {
    const a = await make();
    const submitted = (await act(ana, a, 'submit')).body.data;
    await act(admin, submitted, 'publish');

    const res = await call('delete', `/api/analyses/${a.id}`, ana);

    expect(res.status).toBe(409);
  });

  it('alt utilizator nu poate șterge (404 dacă nu o vede)', async () => {
    const a = await make();
    const res = await call('delete', `/api/analyses/${a.id}`, bob);

    expect(res.status).toBe(404);
  });
});

describe('POST /api/analyses/:id/transitions', () => {
  it('fluxul complet: submit → publish → archive, cu istoric', async () => {
    const a = await make();
    const s = await act(ana, a, 'submit');
    expect(s.status).toBe(200);
    expect(s.body.data).toMatchObject({ status: 'SUBMITTED', version: 2 });

    const p = await act(admin, s.body.data, 'publish');
    expect(p.body.data).toMatchObject({ status: 'PUBLISHED', version: 3 });

    const r = await act(ana, p.body.data, 'archive');
    expect(r.body.data).toMatchObject({ status: 'ARCHIVED', version: 4 });

    const history = await call('get', `/api/analyses/${a.id}/history`, ana);
    expect(history.status).toBe(200);
    expect(history.body.data.map((h) => h.toStatus)).toEqual([
      'SUBMITTED',
      'PUBLISHED',
      'ARCHIVED',
    ]);
  });

  it('respingerea cere comentariu (400), apoi merge și se poate revizui', async () => {
    const a = await make();
    const s = (await act(ana, a, 'submit')).body.data;

    const fara = await act(admin, s, 'reject');
    expect(fara.status).toBe(400);

    const rej = await act(admin, s, 'reject', 'Mai multe detalii');
    expect(rej.body.data.status).toBe('REJECTED');

    const rev = await act(ana, rej.body.data, 'revise');
    expect(rev.body.data.status).toBe('DRAFT');
  });

  it('un analist nu poate publica (403)', async () => {
    const a = await make();
    const s = (await act(ana, a, 'submit')).body.data;

    const res = await act(ana, s, 'publish');

    expect(res.status).toBe(403);
  });

  it('acțiune imposibilă din starea curentă → 409', async () => {
    const a = await make();
    const res = await act(admin, a, 'publish');

    expect(res.status).toBe(409);
  });

  it('acțiune necunoscută → 400', async () => {
    const a = await make();
    const res = await act(ana, a, 'explodeaza');

    expect(res.status).toBe(400);
  });

  it('dublu click: a doua cerere cu aceeași versiune primește 409', async () => {
    const a = await make();
    const first = await act(ana, a, 'submit');
    const second = await act(ana, a, 'submit');

    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
  });
});

describe('GET /api/analyses/:id/history', () => {
  it('alt utilizator pe o analiză PUBLISHED → 403', async () => {
    const a = await make();
    const s = (await act(ana, a, 'submit')).body.data;
    await act(admin, s, 'publish');

    const res = await call('get', `/api/analyses/${a.id}/history`, bob);

    expect(res.status).toBe(403);
  });

  it('adminul vede istoricul oricărei analize', async () => {
    const a = await make();
    await act(ana, a, 'submit');

    const res = await call('get', `/api/analyses/${a.id}/history`, admin);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
  });
});

describe('securitate', () => {
  it('nu apar câmpuri interne sau de utilizator în răspunsuri', async () => {
    const a = await make();
    const res = await call('get', `/api/analyses/${a.id}`, ana);

    expect(Object.keys(res.body.data).sort()).toEqual(
      ['config', 'datasetId', 'id', 'name', 'ownerId', 'status', 'version'].sort(),
    );
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/i);
  });

  it('ruta analizelor nu poate fi păcălită cu un id SQL', async () => {
    const res = await call('get', '/api/analyses/1%20OR%201=1', ana);

    expect(res.status).toBe(400);
  });
});
