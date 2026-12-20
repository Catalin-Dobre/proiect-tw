import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/config/database.js';
import { Dataset, Record } from '../../src/modules/datasets/dataset.model.js';
import { seedDataset } from '../../src/seed/datasets.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { migrateDown, migrateUp } from '../helpers/database.js';

// Catalogul de seturi de date: citire pentru orice utilizator autentificat, scriere doar
// pentru admin. Criteriile F3.1–F3.5 din docs/requirements.md.

let app;
let admin;
let adminAgent;
let analystAgent;

const FIELDS = ['createdBy', 'currency', 'description', 'id', 'name', 'rowCount', 'source'];

beforeAll(async () => {
  await migrateUp();
  app = createApp();
  admin = await createUser('admin@example.com', 'admin');
  adminAgent = await loginAs(app, admin);
  analystAgent = await loginAs(app, await createUser('ana@example.com'));
});

afterAll(migrateDown);

beforeEach(async () => {
  await Record.destroy({ where: {} });
  await Dataset.destroy({ where: {} });
});

const createEmpty = (name = 'Gol', currency = 'EUR') =>
  Dataset.create({ name, currency, createdBy: admin.id });

describe('GET /api/datasets și /api/datasets/:id', () => {
  it('orice utilizator autentificat vede catalogul, cu câmpurile din contract', async () => {
    await createEmpty('A');
    await createEmpty('B', 'RON');

    const res = await analystAgent.get('/api/datasets');
    expect(res.status).toBe(200);
    expect(res.body.data.map((d) => [d.name, d.currency])).toEqual([
      ['A', 'EUR'],
      ['B', 'RON'],
    ]);
    expect(Object.keys(res.body.data[0]).sort()).toEqual(FIELDS);
  });

  it('întoarce un set după id; 404 dacă nu există; 400 pentru id invalid', async () => {
    const dataset = await createEmpty();
    const res = await analystAgent.get(`/api/datasets/${dataset.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: dataset.id, name: 'Gol', rowCount: 0 });

    expect((await analystAgent.get('/api/datasets/999999')).status).toBe(404);
    expect((await analystAgent.get('/api/datasets/abc')).status).toBe(400);
    expect((await analystAgent.get('/api/datasets/0')).status).toBe(400);
  });

  it('fără sesiune -> 401', async () => {
    expect((await request(app).get('/api/datasets')).status).toBe(401);
    expect((await request(app).get('/api/datasets/1')).status).toBe(401);
  });
});

describe('POST /api/datasets', () => {
  it('adminul creează un set gol; rowCount și createdBy le pune serverul (F3.2)', async () => {
    const res = await adminAgent
      .post('/api/datasets')
      .send({ name: '  Vanzari 2026  ', description: 'test', currency: 'RON' });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'Vanzari 2026',
      description: 'test',
      source: null,
      currency: 'RON',
      rowCount: 0,
      createdBy: admin.id,
    });
    expect(Object.keys(res.body.data).sort()).toEqual(FIELDS);
  });

  it('un analist primește 403 (F3.1)', async () => {
    const res = await analystAgent.post('/api/datasets').send({ name: 'X', currency: 'EUR' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(await Dataset.count()).toBe(0);
  });

  it('un nume duplicat -> 409 (F3.3)', async () => {
    await createEmpty('Dublu');
    const res = await adminAgent.post('/api/datasets').send({ name: 'Dublu', currency: 'EUR' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it.each([
    [{ currency: 'EUR' }, 'name'],
    [{ name: '   ', currency: 'EUR' }, 'name'],
    [{ name: 'X' }, 'currency'],
    [{ name: 'X', currency: 'JPY' }, 'currency'],
    [{ name: 'X', currency: 'EUR', rowCount: 100000 }, 'body'],
    [{ name: 'X', currency: 'EUR', createdBy: 99 }, 'body'],
  ])('%j -> 400', async (body, field) => {
    const res = await adminAgent.post('/api/datasets').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });
});

describe('PATCH /api/datasets/:id', () => {
  it('adminul modifică numele și descrierea', async () => {
    const dataset = await createEmpty();
    const res = await adminAgent
      .patch(`/api/datasets/${dataset.id}`)
      .send({ name: 'Nou', description: null });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Nou', description: null, currency: 'EUR' });
  });

  it('moneda unui set gol se poate schimba', async () => {
    const dataset = await createEmpty();
    const res = await adminAgent.patch(`/api/datasets/${dataset.id}`).send({ currency: 'USD' });
    expect(res.status).toBe(200);
    expect(res.body.data.currency).toBe('USD');
  });

  it('moneda unui set cu înregistrări nu se schimbă -> 409 (F3.5)', async () => {
    const dataset = await seedDataset(
      { name: 'Plin', source: 'test', currency: 'EUR', seed: 1, count: 3 },
      admin.id,
    );
    const res = await adminAgent.patch(`/api/datasets/${dataset.id}`).send({ currency: 'RON' });
    expect(res.status).toBe(409);
    expect((await Dataset.findByPk(dataset.id)).currency).toBe('EUR');

    // Aceeași monedă nu e o schimbare, deci e permisă.
    const same = await adminAgent
      .patch(`/api/datasets/${dataset.id}`)
      .send({ currency: 'EUR', name: 'Plin 2' });
    expect(same.status).toBe(200);
  });

  it('un nume deja folosit -> 409', async () => {
    await createEmpty('Ocupat');
    const dataset = await createEmpty('Liber');
    const res = await adminAgent.patch(`/api/datasets/${dataset.id}`).send({ name: 'Ocupat' });
    expect(res.status).toBe(409);
  });

  it('403 pentru analist, 404 pentru set inexistent, 400 pentru corp gol sau câmp necunoscut', async () => {
    const dataset = await createEmpty();
    expect(
      (await analystAgent.patch(`/api/datasets/${dataset.id}`).send({ name: 'X' })).status,
    ).toBe(403);
    expect((await adminAgent.patch('/api/datasets/999999').send({ name: 'X' })).status).toBe(404);
    expect((await adminAgent.patch(`/api/datasets/${dataset.id}`).send({})).status).toBe(400);
    expect(
      (await adminAgent.patch(`/api/datasets/${dataset.id}`).send({ rowCount: 5 })).status,
    ).toBe(400);
  });
});

describe('DELETE /api/datasets/:id', () => {
  it('adminul șterge un set fără analize, împreună cu înregistrările lui', async () => {
    const dataset = await seedDataset(
      { name: 'De sters', source: 'test', currency: 'EUR', seed: 2, count: 50 },
      admin.id,
    );
    const res = await adminAgent.delete(`/api/datasets/${dataset.id}`);
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(await Dataset.findByPk(dataset.id)).toBeNull();
    expect(await Record.count({ where: { datasetId: dataset.id } })).toBe(0);
  });

  it('403 pentru analist, 404 pentru set inexistent', async () => {
    const dataset = await createEmpty();
    expect((await analystAgent.delete(`/api/datasets/${dataset.id}`)).status).toBe(403);
    expect(await Dataset.findByPk(dataset.id)).not.toBeNull();
    expect((await adminAgent.delete('/api/datasets/999999')).status).toBe(404);
  });

  describe('cu analize atașate (F3.4)', () => {
    // Migrarea tabelei analyses e în modulul lui Alexandru, încă neintegrat. Aici e doar
    // cheia străină care contează: analyses.datasetId -> datasets(id) ON DELETE RESTRICT.
    beforeAll(async () => {
      await sequelize.query(`
        CREATE TABLE analyses (
          id INTEGER PRIMARY KEY,
          datasetId INTEGER NOT NULL REFERENCES datasets (id) ON DELETE RESTRICT
        )
      `);
    });

    afterAll(async () => {
      await sequelize.query('DROP TABLE analyses');
    });

    it('ștergerea e blocată -> 409, iar setul și rândurile rămân', async () => {
      const dataset = await seedDataset(
        { name: 'Cu analize', source: 'test', currency: 'EUR', seed: 3, count: 20 },
        admin.id,
      );
      await sequelize.query('INSERT INTO analyses (datasetId) VALUES (?)', {
        replacements: [dataset.id],
      });

      const res = await adminAgent.delete(`/api/datasets/${dataset.id}`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
      expect(await Record.count({ where: { datasetId: dataset.id } })).toBe(20);

      await sequelize.query('DELETE FROM analyses');
    });
  });
});
