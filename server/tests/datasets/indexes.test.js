import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sequelize } from '../../src/config/database.js';
import {
  GROUP_BY,
  aggregateQuery,
  recordsQuery,
} from '../../src/modules/datasets/datasets.service.js';
import { SORT_COLUMNS } from '../../src/modules/datasets/datasetFilters.js';
import { seedDataset } from '../../src/seed/datasets.js';
import { migrateDown, migrateUp } from '../helpers/database.js';
import * as widen from '../../migrations/20261221120000-widen-records-indexes.js';

// Indexurile din M3 (docs/architecture.md, ADR 0001): fiecare index pe records conține toate
// coloanele, deci nicio interogare din API nu mai citește rândurile din tabel.

const RECORD_COLUMNS = [
  'datasetId',
  'date',
  'id',
  'region',
  'category',
  'product',
  'channel',
  'quantity',
  'unitPriceCents',
];
const INDEXES = [
  'idx_records_dataset_category_date',
  'idx_records_dataset_date',
  'idx_records_dataset_region_date',
];

let datasetId;
let sample;

beforeAll(async () => {
  await migrateUp();
  await sequelize.query(
    "INSERT INTO users (email, passwordHash, role) VALUES ('idx@example.com', 'x', 'admin')",
  );
  const [[user]] = await sequelize.query('SELECT id FROM users');
  const dataset = await seedDataset(
    { name: 'Indexuri', source: 'test', currency: 'EUR', seed: 5, count: 3_000 },
    user.id,
  );
  datasetId = dataset.id;
  [[sample]] = await sequelize.query('SELECT * FROM records LIMIT 1');
});

afterAll(async () => {
  await migrateDown();
});

const indexColumns = async (name) => {
  const [rows] = await sequelize.query(`PRAGMA index_info(${name})`);
  return rows.sort((a, b) => a.seqno - b.seqno).map((row) => row.name);
};

const plan = async ({ sql, values }) => {
  const rows = await sequelize.query(`EXPLAIN QUERY PLAN ${sql}`, {
    replacements: values,
    type: 'SELECT',
  });
  return rows.map((row) => row.detail);
};

// Toate combinațiile de câte un filtru sau două, plus toate filtrele deodată.
function filterCombinations() {
  const single = {
    region: { region: sample.region },
    category: { category: sample.category },
    product: { product: sample.product },
    channel: { channel: sample.channel },
    dates: { dateFrom: '2024-03-01', dateTo: '2024-05-31' },
  };
  const names = Object.keys(single);
  const combinations = [{}];
  names.forEach((first, i) => {
    combinations.push(single[first]);
    for (const second of names.slice(i + 1)) {
      combinations.push({ ...single[first], ...single[second] });
    }
  });
  combinations.push(Object.assign({}, ...Object.values(single)));
  return combinations;
}

describe('indexurile acoperitoare pe records', () => {
  it('fiecare index conține toate coloanele tabelei, cu prefixul de filtrare și ordonare', async () => {
    const [rows] = await sequelize.query(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'records' AND name LIKE 'idx_%' ORDER BY name",
    );
    expect(rows.map((row) => row.name)).toEqual(INDEXES);

    expect((await indexColumns('idx_records_dataset_date')).slice(0, 3)).toEqual([
      'datasetId',
      'date',
      'id',
    ]);
    expect((await indexColumns('idx_records_dataset_region_date')).slice(0, 4)).toEqual([
      'datasetId',
      'region',
      'date',
      'id',
    ]);
    expect((await indexColumns('idx_records_dataset_category_date')).slice(0, 4)).toEqual([
      'datasetId',
      'category',
      'date',
      'id',
    ]);
    for (const name of INDEXES) {
      expect([...(await indexColumns(name))].sort()).toEqual([...RECORD_COLUMNS].sort());
    }
  });

  it('nicio listare (filtre x sortări, cu și fără cursor) nu citește din tabel', async () => {
    const sorts = SORT_COLUMNS.flatMap((column) => [column, `-${column}`]);
    for (const filters of filterCombinations()) {
      for (const sort of sorts) {
        for (const after of [null, { value: sample[sort.replace('-', '')], id: sample.id }]) {
          const detail = await plan(recordsQuery(datasetId, filters, sort, after, 51));
          const access = detail.filter((line) => /^(SEARCH|SCAN) records/.test(line));
          expect(access, `${JSON.stringify(filters)} ${sort}`).not.toHaveLength(0);
          for (const line of access) {
            expect(line, `${JSON.stringify(filters)} ${sort}: ${line}`).toMatch(
              /USING COVERING INDEX/,
            );
          }
        }
      }
    }
  });

  it('nicio agregare (filtre x grupări) nu citește din tabel', async () => {
    for (const filters of filterCombinations()) {
      for (const groupBy of Object.keys(GROUP_BY)) {
        const detail = await plan(aggregateQuery(datasetId, filters, groupBy, 'revenue'));
        const access = detail.filter((line) => /^(SEARCH|SCAN) records/.test(line));
        expect(access).not.toHaveLength(0);
        for (const line of access) {
          expect(line, `${JSON.stringify(filters)} ${groupBy}: ${line}`).toMatch(
            /USING COVERING INDEX/,
          );
        }
      }
    }
  });

  it('prima pagină sortată după dată folosește ordinea indexului, fără sortare temporară', async () => {
    for (const filters of [{}, { region: sample.region }, { category: sample.category }]) {
      const detail = await plan(recordsQuery(datasetId, filters, '-date', null, 51));
      expect(detail.join(' | ')).not.toMatch(/USE TEMP B-TREE FOR ORDER BY/);
    }
  });
});

describe('migrarea 20261221120000-widen-records-indexes', () => {
  it('down revine la indexurile din M2, iar up le extinde din nou', async () => {
    const queryInterface = sequelize.getQueryInterface();

    await widen.down(queryInterface);
    expect(await indexColumns('idx_records_dataset_date')).toEqual([
      'datasetId',
      'date',
      'id',
      'channel',
      'quantity',
      'unitPriceCents',
    ]);
    expect(await indexColumns('idx_records_dataset_region_date')).toHaveLength(6);
    expect(await indexColumns('idx_records_dataset_category_date')).toHaveLength(6);

    await widen.up(queryInterface);
    for (const name of INDEXES) {
      expect(await indexColumns(name)).toHaveLength(RECORD_COLUMNS.length);
    }
  });

  it('cu indexurile din M2, filtrul pe produs citește din tabel (defectul reparat)', async () => {
    const queryInterface = sequelize.getQueryInterface();
    await widen.down(queryInterface);
    try {
      const detail = await plan(
        recordsQuery(datasetId, { product: sample.product }, 'quantity', null, 51),
      );
      const access = detail.find((line) => /^(SEARCH|SCAN) records/.test(line));
      expect(access).not.toMatch(/COVERING INDEX/);
    } finally {
      await widen.up(queryInterface);
    }
  });
});
