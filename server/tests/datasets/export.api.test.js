import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { Dataset, Record } from '../../src/modules/datasets/dataset.model.js';
import { getConversion } from '../../src/modules/datasets/rates.js';
import { seedDataset } from '../../src/seed/datasets.js';
import { AppError } from '../../src/utils/AppError.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { migrateDown, migrateUp } from '../helpers/database.js';
import { walkRecords } from './helpers.js';

// GET /api/datasets/:id/export.csv — criteriile F4.1–F4.5.
// Serviciul de cursuri (modulul integrations) e înlocuit cu o simulare, ca testele să nu
// depindă de internet și să poată reproduce căderea lui.
vi.mock('../../src/modules/datasets/rates.js', () => ({ getConversion: vi.fn() }));

let app;
let agent;
let small;
let seeded;

const RATE = 4.9765;
const fakeConversion = {
  currency: 'RON',
  rate: RATE,
  date: '2026-12-18',
  convert: (cents) => Math.round(cents * RATE),
};

const lines = (text) => text.split('\r\n').filter(Boolean);
const exportCsv = (id, query = {}) => agent.get(`/api/datasets/${id}/export.csv`).query(query);

beforeAll(async () => {
  await migrateUp();
  app = createApp();
  const admin = await createUser('admin@example.com', 'admin');
  agent = await loginAs(app, await createUser('ana@example.com'));

  small = await Dataset.create({ name: 'Mic', currency: 'EUR', createdBy: admin.id });
  const base = { datasetId: small.id, category: 'Casa', channel: 'online', quantity: 2 };
  await Record.bulkCreate([
    { ...base, date: '2024-01-10', region: 'Vest', product: 'Cana', unitPriceCents: 1000 },
    {
      ...base,
      date: '2024-01-11',
      region: '+40 Vest',
      product: '=HYPERLINK("x")',
      unitPriceCents: 1,
    },
    { ...base, date: '2024-01-12', region: 'Vest', product: 'Cana, mare', unitPriceCents: 1999 },
  ]);
  seeded = await seedDataset(
    { name: 'Generat', source: 'test', currency: 'EUR', seed: 8, count: 2_500 },
    admin.id,
  );
});

afterAll(migrateDown);

beforeEach(() => {
  getConversion.mockReset();
});

describe('conținutul fișierului', () => {
  it('trimite un CSV cu antetele și coloanele din contract', async () => {
    const res = await exportCsv(small.id, { sort: 'date' });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="dataset-${small.id}.csv"`,
    );
    const [header, first] = lines(res.text);
    expect(header).toBe(
      'id,date,region,category,product,channel,quantity,unitPrice,total,currency',
    );
    expect(first).toMatch(/^\d+,2024-01-10,Vest,Casa,Cana,online,2,10\.00,20\.00,EUR$/);
  });

  it('neutralizează formulele și pune ghilimele unde trebuie (F4.4)', async () => {
    const [, , second, third] = lines((await exportCsv(small.id, { sort: 'date' })).text);
    expect(second).toContain(",'+40 Vest,");
    expect(second).toContain(',"\'=HYPERLINK(""x"")",');
    expect(third).toContain(',"Cana, mare",');
  });

  it.each([
    [{}],
    [{ sort: 'quantity', region: 'Vest' }],
    [{ sort: '-unitPriceCents', dateFrom: '2024-01-01', dateTo: '2024-06-30', channel: 'store' }],
  ])('conține exact rândurile din paginare, în aceeași ordine (F4.1): %j', async (query) => {
    const res = await exportCsv(seeded.id, query);
    const ids = lines(res.text)
      .slice(1)
      .map((line) => Number(line.split(',')[0]));

    expect(ids).toEqual(await walkRecords(agent, seeded.id, { ...query, limit: 100 }));
    expect(ids.length).toBeGreaterThan(0);
  });

  it('exportă tot setul, peste mărimea unui lot (2.500 de rânduri)', async () => {
    const res = await exportCsv(seeded.id);
    expect(lines(res.text)).toHaveLength(2_501);
  });

  it('un rezultat gol are doar antetul', async () => {
    const res = await exportCsv(small.id, { region: 'Nu exista' });
    expect(res.status).toBe(200);
    expect(lines(res.text)).toHaveLength(1);
  });
});

describe('conversia valutară (F4.2, F4.3)', () => {
  it('păstrează sumele originale și adaugă suma convertită, cu un singur curs', async () => {
    getConversion.mockResolvedValue(fakeConversion);
    const res = await exportCsv(small.id, { sort: 'date', currency: 'RON' });

    expect(res.status).toBe(200);
    expect(getConversion).toHaveBeenCalledTimes(1);
    expect(getConversion).toHaveBeenCalledWith('EUR', 'RON');
    const [header, first] = lines(res.text);
    expect(header).toMatch(/,currency,convertedTotal,convertedCurrency,rate,rateDate$/);
    // 2000 bani * 4.9765 = 9953 -> 99.53
    expect(first).toMatch(/,20\.00,EUR,99\.53,RON,4\.9765,2026-12-18$/);
  });

  it('aceeași monedă ca setul: fără conversie și fără coloane în plus', async () => {
    const res = await exportCsv(small.id, { currency: 'EUR' });
    expect(res.status).toBe(200);
    expect(getConversion).not.toHaveBeenCalled();
    expect(lines(res.text)[0]).toMatch(/,currency$/);
  });

  it('fără curs disponibil -> 502 în formatul comun, nu un fișier incomplet', async () => {
    getConversion.mockRejectedValue(
      new AppError('EXTERNAL_SERVICE_ERROR', 'Serviciul de cursuri valutare nu răspunde'),
    );
    const res = await exportCsv(small.id, { currency: 'RON' });

    expect(res.status).toBe(502);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.error.code).toBe('EXTERNAL_SERVICE_ERROR');
  });
});

describe('validare, acces și existență', () => {
  it.each([
    [{ currency: 'JPY' }, 'currency'],
    [{ sort: 'region' }, 'sort'],
    [{ limit: 10 }, 'query'],
    [{ dateFrom: '2024-02-30' }, 'dateFrom'],
  ])('%j -> 400', async (query, field) => {
    const res = await exportCsv(small.id, query);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });

  it('401 fără sesiune, 404 pentru set inexistent', async () => {
    expect((await request(app).get(`/api/datasets/${small.id}/export.csv`)).status).toBe(401);
    expect((await exportCsv(999_999)).status).toBe(404);
  });
});
