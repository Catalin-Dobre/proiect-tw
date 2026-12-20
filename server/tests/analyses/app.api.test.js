import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/config/database.js';
import { Dataset } from '../../src/modules/datasets/dataset.model.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { migrateDown, migrateUp } from '../helpers/database.js';

// Analizele prin aplicația reală: rutele montate în app.js, autentificare cu cookie de sesiune,
// schema din migrări. Regulile detaliate sunt în routes.test.js; aici se verifică legătura dintre
// module (autentificare, roluri, set de date).

let app;
let ana;
let bob;
let admin;
let datasetId;

const CONFIG = { groupBy: 'month', metric: 'revenue', chartType: 'bar' };

beforeAll(async () => {
  await migrateUp();
  app = createApp();
});
afterAll(migrateDown);

beforeEach(async () => {
  await sequelize.query('DELETE FROM analysis_transitions');
  await sequelize.query('DELETE FROM analyses');
  await Dataset.destroy({ where: {} });
  await sequelize.query('DELETE FROM users');
  ana = await loginAs(app, await createUser('ana@example.com'));
  bob = await loginAs(app, await createUser('bob@example.com'));
  const adminUser = await createUser('admin@example.com', 'admin');
  admin = await loginAs(app, adminUser);
  datasetId = (await Dataset.create({ name: 'Vânzări', currency: 'EUR', createdBy: adminUser.id }))
    .id;
});

const create = (agent, name = 'Raport') =>
  agent.post('/api/analyses').send({ name, datasetId, config: CONFIG });

describe('autentificare', () => {
  it.each([
    ['get', '/api/analyses'],
    ['post', '/api/analyses'],
    ['get', '/api/analyses/1'],
    ['get', '/api/analyses/1/history'],
  ])('%s %s fără sesiune răspunde 401 în formatul comun', async (method, path) => {
    const res = await request(app)[method](path);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('flux complet prin aplicație', () => {
  it('analistul creează și trimite, adminul publică, analistul arhivează; istoricul păstrează totul', async () => {
    const created = await create(ana);
    expect(created.status).toBe(201);
    const id = created.body.data.id;

    const submitted = await ana
      .post(`/api/analyses/${id}/transitions`)
      .send({ action: 'submit', version: 1 });
    expect(submitted.body.data).toMatchObject({ status: 'SUBMITTED', version: 2 });

    const published = await admin
      .post(`/api/analyses/${id}/transitions`)
      .send({ action: 'publish', version: 2 });
    expect(published.body.data).toMatchObject({ status: 'PUBLISHED', version: 3 });

    // Un alt analist vede analiza publicată, dar nu o poate modifica.
    expect((await bob.get(`/api/analyses/${id}`)).status).toBe(200);
    expect((await bob.patch(`/api/analyses/${id}`).send({ version: 3, name: 'X' })).status).toBe(
      403,
    );

    const archived = await ana
      .post(`/api/analyses/${id}/transitions`)
      .send({ action: 'archive', version: 3 });
    expect(archived.body.data.status).toBe('ARCHIVED');
    // După arhivare, analiza dispare pentru ceilalți analiști.
    expect((await bob.get(`/api/analyses/${id}`)).status).toBe(404);

    const history = await ana.get(`/api/analyses/${id}/history`);
    expect(history.body.data.map((h) => [h.fromStatus, h.toStatus])).toEqual([
      ['DRAFT', 'SUBMITTED'],
      ['SUBMITTED', 'PUBLISHED'],
      ['PUBLISHED', 'ARCHIVED'],
    ]);
  });

  it('rolul vine din baza de date, nu din cerere: un analist nu poate publica', async () => {
    const id = (await create(ana)).body.data.id;
    await ana.post(`/api/analyses/${id}/transitions`).send({ action: 'submit', version: 1 });

    const res = await ana
      .post(`/api/analyses/${id}/transitions`)
      .send({ action: 'publish', version: 2, role: 'admin' });

    expect(res.status).toBe(400); // câmp necunoscut
    const res2 = await ana
      .post(`/api/analyses/${id}/transitions`)
      .send({ action: 'publish', version: 2 });
    expect(res2.status).toBe(403);
  });

  it('listarea: analistul vede ale lui și pe cele publicate; adminul vede tot', async () => {
    await create(ana, 'A1');
    await create(bob, 'B1');

    expect((await ana.get('/api/analyses')).body.data.map((a) => a.name)).toEqual(['A1']);
    expect((await admin.get('/api/analyses')).body.data).toHaveLength(2);
  });

  it('ștergerea setului de date e blocată cât timp există analize pe el (F3.4)', async () => {
    await create(ana);

    const res = await admin.delete(`/api/datasets/${datasetId}`);

    expect(res.status).toBe(409);
  });

  it('la configurare greșită primește 400 cu detalii pe câmp, nu 500', async () => {
    const res = await ana.post('/api/analyses').send({
      name: 'X',
      datasetId,
      config: { groupBy: 'zi', metric: 'revenue', chartType: 'bar' },
    });

    expect(res.status).toBe(400);
    expect(res.body.error.details.some((d) => d.field.startsWith('config'))).toBe(true);
  });
});
