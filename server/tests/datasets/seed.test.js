import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sequelize } from '../../src/config/database.js';
import { Dataset, Record } from '../../src/modules/datasets/dataset.model.js';
import {
  DEFAULT_DATASETS,
  removeDatasets,
  seedDataset,
  seedDatasets,
} from '../../src/seed/datasets.js';
import { migrateDown, migrateUp } from '../helpers/database.js';
import * as addIndexes from '../../migrations/20261219100200-add-records-indexes.js';

// Bază SQLite în memorie, cu toate migrările reale (inclusiv users).
let userId;

const spec = (overrides = {}) => ({
  name: 'Test',
  description: 'set de test',
  source: 'seed',
  currency: 'RON',
  seed: 99,
  count: 2_500,
  ...overrides,
});

const insertRecord = (overrides = {}) =>
  sequelize.query(
    `INSERT INTO records (datasetId, date, region, category, product, channel, quantity, unitPriceCents)
     VALUES (:datasetId, :date, 'Vest', 'Casa', 'Cana', :channel, :quantity, :unitPriceCents)`,
    {
      replacements: {
        datasetId: 1,
        date: '2024-05-01',
        channel: 'online',
        quantity: 1,
        unitPriceCents: 100,
        ...overrides,
      },
    },
  );

const totals = async (datasetId) => {
  const [[row]] = await sequelize.query(
    `SELECT COUNT(*) AS n, SUM(quantity * unitPriceCents) AS value, MIN(date) AS first
     FROM records WHERE datasetId = :datasetId`,
    { replacements: { datasetId } },
  );
  return row;
};

beforeAll(async () => {
  await migrateUp();
  const [, meta] = await sequelize.query(
    "INSERT INTO users (email, passwordHash, role) VALUES ('admin@test.ro', 'x', 'admin')",
  );
  userId = meta.lastID;
});

afterAll(async () => {
  await migrateDown();
});

describe('seedDataset', () => {
  it('inserează toate rândurile, în loturi, și actualizează rowCount', async () => {
    const dataset = await seedDataset(spec(), userId);

    expect(dataset.rowCount).toBe(2_500);
    expect(await Record.count({ where: { datasetId: dataset.id } })).toBe(2_500);
    const fresh = await Dataset.findByPk(dataset.id);
    expect(fresh.rowCount).toBe(2_500);
    expect(fresh.currency).toBe('RON');
  });

  it('la o nouă rulare înlocuiește setul, nu îl dublează, și dă aceleași date', async () => {
    const first = await seedDataset(spec({ name: 'Repetat' }), userId);
    const before = await totals(first.id);
    const allBefore = await Record.count();
    const second = await seedDataset(spec({ name: 'Repetat' }), userId);

    // SQLite poate refolosi id-ul setului șters, deci comparăm totalurile,
    // nu presupunem că id-ul se schimbă.
    expect(await Dataset.count({ where: { name: 'Repetat' } })).toBe(1);
    expect(await Record.count()).toBe(allBefore);
    expect(await totals(second.id)).toEqual(before);
  });

  it('anulează tot setul dacă inserarea eșuează', async () => {
    const before = await Record.count();
    await expect(
      seedDataset(spec({ name: 'Moneda gresita', currency: 'JPY' }), userId),
    ).rejects.toThrow();
    await expect(seedDataset(spec({ name: 'Fara user' }), 999_999)).rejects.toThrow();

    expect(await Record.count()).toBe(before);
    expect(await Dataset.count({ where: { name: ['Moneda gresita', 'Fara user'] } })).toBe(0);
  });
});

describe('seedDatasets și removeDatasets', () => {
  it('creează toate seturile din listă, în ordine', async () => {
    const created = await seedDatasets(userId, [
      spec({ name: 'Lista A', count: 30 }),
      spec({ name: 'Lista B', count: 0, currency: 'EUR' }),
    ]);
    expect(created.map((d) => [d.name, d.rowCount, d.currency])).toEqual([
      ['Lista A', 30, 'RON'],
      ['Lista B', 0, 'EUR'],
    ]);
  });

  it('șterge doar seturile cerute, cu rândurile lor', async () => {
    const keep = await seedDataset(spec({ name: 'Ramane', count: 5 }), userId);
    const gone = await seedDataset(spec({ name: 'Se sterge', count: 5 }), userId);

    expect(await removeDatasets(['Se sterge', 'Nu exista'])).toBe(1);
    expect(await Record.count({ where: { datasetId: gone.id } })).toBe(0);
    expect(await Record.count({ where: { datasetId: keep.id } })).toBe(5);
    expect(await removeDatasets(['Nu exista'])).toBe(0);
  });

  it('are implicit cel puțin 100.000 de rânduri în setul principal', () => {
    expect(DEFAULT_DATASETS[0].count).toBeGreaterThanOrEqual(100_000);
    expect(new Set(DEFAULT_DATASETS.map((d) => d.name)).size).toBe(DEFAULT_DATASETS.length);
  });
});

describe('constrângerile din baza de date', () => {
  let datasetId;

  beforeAll(async () => {
    const dataset = await seedDataset(spec({ name: 'Constrangeri', count: 0 }), userId);
    datasetId = dataset.id;
  });

  it('acceptă un rând valid', async () => {
    await expect(insertRecord({ datasetId })).resolves.toBeDefined();
  });

  it.each([
    ['preț negativ', { unitPriceCents: -1 }],
    ['preț zecimal', { unitPriceCents: 9.99 }],
    ['cantitate zero', { quantity: 0 }],
    ['cantitate zecimală', { quantity: 1.5 }],
    ['dată inexistentă', { date: '2025-02-30' }],
    ['dată în alt format', { date: '01.05.2024' }],
    ['canal necunoscut', { channel: 'phone' }],
    ['set de date inexistent', { datasetId: 999_999 }],
  ])('respinge %s', async (_label, overrides) => {
    await expect(insertRecord({ datasetId, ...overrides })).rejects.toThrow();
  });

  it('respinge o monedă din afara listei și un rowCount negativ', async () => {
    const insertDataset = (name, currency, rowCount) =>
      sequelize.query(
        `INSERT INTO datasets (name, currency, rowCount, createdBy)
         VALUES (:name, :currency, :rowCount, :userId)`,
        { replacements: { name, currency, rowCount, userId } },
      );
    await expect(insertDataset('JPY', 'JPY', 0)).rejects.toThrow();
    await expect(insertDataset('Negativ', 'EUR', -1)).rejects.toThrow();
  });

  it('șterge rândurile odată cu setul (CASCADE)', async () => {
    const dataset = await seedDataset(spec({ name: 'Cascade', count: 10 }), userId);
    await sequelize.query('DELETE FROM datasets WHERE id = :id', {
      replacements: { id: dataset.id },
    });
    expect(await Record.count({ where: { datasetId: dataset.id } })).toBe(0);
  });

  it('nu lasă ștergerea unui utilizator care are seturi de date (RESTRICT)', async () => {
    await expect(
      sequelize.query('DELETE FROM users WHERE id = :userId', { replacements: { userId } }),
    ).rejects.toThrow();
  });
});

describe('migrarea cu indexuri', () => {
  const indexNames = async () => {
    const [rows] = await sequelize.query(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'records' AND name LIKE 'idx_%' ORDER BY name",
    );
    return rows.map((row) => row.name);
  };

  it('creează cele trei indexuri și le poate șterge', async () => {
    const queryInterface = sequelize.getQueryInterface();
    const expected = [
      'idx_records_dataset_category_date',
      'idx_records_dataset_date',
      'idx_records_dataset_region_date',
    ];

    // migrateUp le-a creat deja.
    expect(await indexNames()).toEqual(expected);
    await addIndexes.down(queryInterface);
    expect(await indexNames()).toEqual([]);
    await addIndexes.up(queryInterface);
    expect(await indexNames()).toEqual(expected);
  });
});
