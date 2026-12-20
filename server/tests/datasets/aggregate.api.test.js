import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Dataset, Record } from '../../src/modules/datasets/dataset.model.js';
import { seedDataset } from '../../src/seed/datasets.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { migrateDown, migrateUp } from '../helpers/database.js';
import { walkRecords } from './helpers.js';

// GET /api/datasets/:id/aggregate. Rezultatele sunt calculate de mână pe un set mic.

let app;
let agent;
let small;
let seeded;

// valoare = quantity * unitPriceCents
const ROWS = [
  ['2024-01-15', 'Vest', 'Casa', 'Cana', 'online', 2, 1000], //   2000
  ['2024-01-20', 'Vest', 'Sport', 'Minge', 'store', 1, 5000], //  5000
  ['2024-02-03', 'Centru', 'Casa', 'Perna', 'online', 3, 1500], // 4500
  ['2024-02-28', 'Centru', 'Casa', 'Cana', 'store', 1, 999], //    999
  ['2024-03-01', 'Vest', 'Casa', 'Cana', 'online', 4, 250], //    1000
];

const get = (query, id = small.id) => agent.get(`/api/datasets/${id}/aggregate`).query(query);

beforeAll(async () => {
  await migrateUp();
  app = createApp();
  const admin = await createUser('admin@example.com', 'admin');
  agent = await loginAs(app, await createUser('ana@example.com'));

  small = await Dataset.create({ name: 'Mic', currency: 'EUR', createdBy: admin.id });
  await Record.bulkCreate(
    ROWS.map(([date, region, category, product, channel, quantity, unitPriceCents]) => ({
      datasetId: small.id,
      date,
      region,
      category,
      product,
      channel,
      quantity,
      unitPriceCents,
    })),
  );
  seeded = await seedDataset(
    { name: 'Generat', source: 'test', currency: 'RON', seed: 5, count: 800 },
    admin.id,
  );
});

afterAll(migrateDown);

describe('corectitudinea agregărilor pe date cunoscute', () => {
  it.each([
    ['none', 'revenue', [{ key: null, value: 13499 }]],
    ['none', 'quantity', [{ key: null, value: 11 }]],
    ['none', 'count', [{ key: null, value: 5 }]],
    // 13499 / 5 = 2699.8 -> 2700
    ['none', 'avgRevenue', [{ key: null, value: 2700 }]],
    [
      'month',
      'revenue',
      [
        { key: '2024-01', value: 7000 },
        { key: '2024-02', value: 5499 },
        { key: '2024-03', value: 1000 },
      ],
    ],
    [
      'region',
      'revenue',
      [
        { key: 'Centru', value: 5499 },
        { key: 'Vest', value: 8000 },
      ],
    ],
    [
      'category',
      'quantity',
      [
        { key: 'Casa', value: 10 },
        { key: 'Sport', value: 1 },
      ],
    ],
    [
      'channel',
      'count',
      [
        { key: 'online', value: 3 },
        { key: 'store', value: 2 },
      ],
    ],
    // online: 7500 / 3 = 2500; store: 5999 / 2 = 2999.5 -> 3000
    [
      'channel',
      'avgRevenue',
      [
        { key: 'online', value: 2500 },
        { key: 'store', value: 3000 },
      ],
    ],
  ])('groupBy=%s, metric=%s', async (groupBy, metric, groups) => {
    const res = await get({ groupBy, metric });
    expect(res.status).toBe(200);
    expect(res.body.data.groupBy).toBe(groupBy);
    expect(res.body.data.metric).toBe(metric);
    expect(res.body.data.groups).toEqual(groups);
  });

  it('aplică filtrele comune', async () => {
    expect(
      (await get({ groupBy: 'none', metric: 'revenue', region: 'Vest' })).body.data.groups,
    ).toEqual([{ key: null, value: 8000 }]);
    expect(
      (
        await get({
          groupBy: 'none',
          metric: 'count',
          dateFrom: '2024-02-01',
          dateTo: '2024-02-29',
        })
      ).body.data.groups,
    ).toEqual([{ key: null, value: 2 }]);
    expect(
      (await get({ groupBy: 'region', metric: 'quantity', category: 'Casa', channel: 'online' }))
        .body.data.groups,
    ).toEqual([
      { key: 'Centru', value: 3 },
      { key: 'Vest', value: 6 },
    ]);
  });

  it('un rezultat gol: 0 pentru sume și număr, null pentru medie, fără grupuri la groupBy', async () => {
    const none = { region: 'Nu exista' };
    expect((await get({ ...none, groupBy: 'none', metric: 'revenue' })).body.data.groups).toEqual([
      { key: null, value: 0 },
    ]);
    expect((await get({ ...none, groupBy: 'none', metric: 'count' })).body.data.groups).toEqual([
      { key: null, value: 0 },
    ]);
    expect(
      (await get({ ...none, groupBy: 'none', metric: 'avgRevenue' })).body.data.groups,
    ).toEqual([{ key: null, value: null }]);
    expect((await get({ ...none, groupBy: 'month', metric: 'revenue' })).body.data.groups).toEqual(
      [],
    );
  });

  it('moneda apare doar la metricile în bani', async () => {
    expect((await get({ groupBy: 'none', metric: 'revenue' })).body.data.currency).toBe('EUR');
    expect((await get({ groupBy: 'none', metric: 'avgRevenue' })).body.data.currency).toBe('EUR');
    expect((await get({ groupBy: 'none', metric: 'quantity' })).body.data.currency).toBeNull();
    expect((await get({ groupBy: 'none', metric: 'count' })).body.data.currency).toBeNull();
  });
});

describe('F1.5: count din aggregate = numărul de rânduri din paginare', () => {
  it.each([
    {},
    { region: 'Vest' },
    { dateFrom: '2024-06-01', dateTo: '2025-06-30', channel: 'store' },
  ])('filtre %j', async (filters) => {
    const res = await get({ ...filters, groupBy: 'month', metric: 'count' }, seeded.id);
    const total = res.body.data.groups.reduce((sum, group) => sum + group.value, 0);
    const ids = await walkRecords(agent, seeded.id, { ...filters, limit: 100 });
    expect(total).toBe(ids.length);
    expect(total).toBeGreaterThan(0);
  });
});

describe('validare, acces și existență', () => {
  it.each([
    [{ metric: 'revenue' }, 'groupBy'],
    [{ groupBy: 'month' }, 'metric'],
    [{ groupBy: 'product', metric: 'revenue' }, 'groupBy'],
    [{ groupBy: 'month', metric: 'max' }, 'metric'],
    [{ groupBy: 'month', metric: 'count', sort: 'date' }, 'query'],
    [
      { groupBy: 'month', metric: 'count', dateFrom: '2024-03-01', dateTo: '2024-01-01' },
      'dateFrom',
    ],
  ])('%j -> 400', async (query, field) => {
    const res = await get(query);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });

  it('401 fără sesiune, 404 pentru un set inexistent', async () => {
    const unauthenticated = await request(app)
      .get(`/api/datasets/${small.id}/aggregate`)
      .query({ groupBy: 'none', metric: 'count' });
    expect(unauthenticated.status).toBe(401);
    expect((await get({ groupBy: 'none', metric: 'count' }, 999_999)).status).toBe(404);
  });
});
