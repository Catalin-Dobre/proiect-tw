import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { iterateRecords } from '../../src/modules/datasets/datasets.service.js';
import { seedDataset } from '../../src/seed/datasets.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { migrateDown, migrateUp } from '../helpers/database.js';
import { expectedIds, walkRecords } from './helpers.js';

// GET /api/datasets/:id/records — criteriile F1.1–F1.4 și F1.6 din docs/requirements.md.

let app;
let agent;
let main;
let other;

const SORTS = ['date', '-date', 'quantity', '-quantity', 'unitPriceCents', '-unitPriceCents'];
const FILTERS = [
  {},
  { region: 'Vest' },
  { dateFrom: '2024-01-02', dateTo: '2024-01-04', channel: 'online' },
  { category: 'Casa', product: 'Cana' },
];

beforeAll(async () => {
  await migrateUp();
  app = createApp();
  const admin = await createUser('admin@example.com', 'admin');
  const ana = await createUser('ana@example.com');
  agent = await loginAs(app, ana);

  // Doar 5 zile și 10 cantități distincte: sute de valori egale, deci departajarea după id
  // contează la fiecare pagină.
  const spec = { source: 'test', currency: 'EUR', startDate: '2024-01-01', endDate: '2024-01-05' };
  main = await seedDataset({ ...spec, name: 'Principal', seed: 3, count: 700 }, admin.id);
  other = await seedDataset({ ...spec, name: 'Alt set', seed: 4, count: 300 }, admin.id);
});

afterAll(migrateDown);

describe('paginarea nu pierde și nu repetă înregistrări (F1.1, invarianta I2)', () => {
  for (const sort of SORTS) {
    for (const filters of FILTERS) {
      it(`sort=${sort}, filtre=${JSON.stringify(filters)}`, async () => {
        const ids = await walkRecords(agent, main.id, { ...filters, sort, limit: 37 });
        const expected = await expectedIds(main.id, { ...filters, sort });

        expect(expected.length).toBeGreaterThan(0);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toEqual(expected);
      });
    }
  }

  it('nu amestecă rândurile altui set de date', async () => {
    const ids = await walkRecords(agent, other.id, { limit: 100 });
    expect(ids).toEqual(await expectedIds(other.id));
    expect(ids).toHaveLength(300);
  });

  it('o pagină exact cât restul rândurilor se termină cu nextCursor null, fără pagină goală', async () => {
    const res = await agent.get(`/api/datasets/${other.id}/records`).query({ limit: 100 });
    let cursor = res.body.page.nextCursor;
    let pages = 1;
    while (cursor) {
      const next = await agent
        .get(`/api/datasets/${other.id}/records`)
        .query({ limit: 100, cursor });
      expect(next.body.data.length).toBeGreaterThan(0);
      cursor = next.body.page.nextCursor;
      pages += 1;
    }
    expect(pages).toBe(3);
  });
});

describe('răspunsul', () => {
  it('are implicit sort=-date și limit=50, cu câmpurile din contract', async () => {
    const res = await agent.get(`/api/datasets/${main.id}/records`);

    expect(res.status).toBe(200);
    expect(res.body.page.limit).toBe(50);
    expect(res.body.data).toHaveLength(50);
    expect(typeof res.body.page.nextCursor).toBe('string');
    expect(Object.keys(res.body.data[0]).sort()).toEqual(
      [
        'category',
        'channel',
        'date',
        'id',
        'product',
        'quantity',
        'region',
        'unitPriceCents',
      ].sort(),
    );
    const expected = await expectedIds(main.id);
    expect(res.body.data.map((row) => row.id)).toEqual(expected.slice(0, 50));
  });

  it('întoarce o listă goală când niciun rând nu se potrivește', async () => {
    const res = await agent.get(`/api/datasets/${main.id}/records`).query({ region: 'Nu exista' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [], page: { limit: 50, nextCursor: null } });
  });

  it('tratează valorile filtrelor ca text, nu ca SQL', async () => {
    const res = await agent
      .get(`/api/datasets/${main.id}/records`)
      .query({ region: "x' OR '1'='1" });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });
});

describe('validarea parametrilor', () => {
  const expect400 = async (query, field) => {
    const res = await agent.get(`/api/datasets/${main.id}/records`).query(query);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  };

  it.each([0, 101, 'abc', 1.5, -3])('limit=%s -> 400 (F1.2)', async (limit) => {
    await expect400({ limit }, 'limit');
  });

  it.each([
    [{ dateFrom: '2024-13-01' }, 'dateFrom'],
    [{ dateTo: '2024-02-30' }, 'dateTo'],
    [{ dateFrom: '01.01.2024' }, 'dateFrom'],
    [{ dateFrom: '2024-03-01', dateTo: '2024-02-01' }, 'dateFrom'],
    [{ channel: 'phone' }, 'channel'],
    [{ sort: 'region' }, 'sort'],
    [{ sort: '-id' }, 'sort'],
    [{ region: '' }, 'region'],
  ])('%j -> 400 (F1.3)', async (query, field) => {
    await expect400(query, field);
  });

  it('respinge un parametru necunoscut, nu îl ignoră', async () => {
    await expect400({ colour: 'red' }, 'query');
  });

  it('respinge un parametru repetat', async () => {
    const res = await agent.get(`/api/datasets/${main.id}/records?region=Vest&region=Vest`);
    expect(res.status).toBe(400);
  });

  it('respinge cursorul folosit cu alte filtre sau altă sortare (F1.4)', async () => {
    const first = await agent
      .get(`/api/datasets/${main.id}/records`)
      .query({ region: 'Vest', limit: 5 });
    const { nextCursor } = first.body.page;

    await expect400({ region: 'Centru', limit: 5, cursor: nextCursor }, 'cursor');
    await expect400({ region: 'Vest', sort: 'date', limit: 5, cursor: nextCursor }, 'cursor');
    await expect400({ limit: 5, cursor: nextCursor }, 'cursor');
    await expect400({ cursor: 'nu-e-cursor' }, 'cursor');
  });
});

describe('acces și existență (F1.6)', () => {
  it('fără autentificare -> 401', async () => {
    const res = await request(app).get(`/api/datasets/${main.id}/records`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('set de date inexistent -> 404', async () => {
    const res = await agent.get('/api/datasets/999999/records');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('id invalid -> 400', async () => {
    expect((await agent.get('/api/datasets/abc/records')).status).toBe(400);
  });
});

describe('iterateRecords (citirea în loturi pentru export)', () => {
  it('întoarce toate rândurile, în ordine, în loturi de cel mult batchSize', async () => {
    const batches = [];
    for await (const rows of iterateRecords(main.id, {
      filters: { region: 'Vest' },
      sort: 'quantity',
      batchSize: 25,
    })) {
      batches.push(rows);
    }
    expect(batches.every((rows) => rows.length <= 25)).toBe(true);
    expect(batches.flat().map((row) => row.id)).toEqual(
      await expectedIds(main.id, { region: 'Vest', sort: 'quantity' }),
    );
  });

  it('nu produce loturi pentru un rezultat gol', async () => {
    const batches = [];
    for await (const rows of iterateRecords(main.id, {
      filters: { region: 'Nu exista' },
      sort: '-date',
    })) {
      batches.push(rows);
    }
    expect(batches).toEqual([]);
  });
});
