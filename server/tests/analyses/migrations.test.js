import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sequelize } from '../../src/config/database.js';
import { createSchema, dropSchema, insertDataset, insertUser } from './helpers/schema.js';

// Verifică migrările analyses, analysis_transitions și exchange_rates pe baza din memorie,
// inclusiv constrângerile din docs/architecture.md.

// Sequelize împachetează eroarea SQLite; mesajul original e în err.original.
const sqliteError = (pattern) => ({ original: expect.objectContaining({ message: pattern }) });
const CHECK = expect.stringMatching(/CHECK constraint failed/);
const UNIQUE = expect.stringMatching(/UNIQUE constraint failed/);
const FOREIGN_KEY = expect.stringMatching(/FOREIGN KEY constraint failed/);

const CONFIG = JSON.stringify({ groupBy: 'month', metric: 'revenue', chartType: 'bar' });

let ownerId;
let adminId;
let datasetId;

const insertAnalysis = (name, overrides = {}) => {
  const row = { ownerId, datasetId, name, config: CONFIG, ...overrides };
  const columns = Object.keys(row);
  return sequelize.query(
    `INSERT INTO analyses (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    { replacements: Object.values(row), type: 'INSERT' },
  );
};

const insertTransition = (analysisId, fromStatus, toStatus, comment = null, actor = adminId) =>
  sequelize.query(
    `INSERT INTO analysis_transitions (analysisId, fromStatus, toStatus, actorId, comment)
     VALUES (?, ?, ?, ?, ?)`,
    { replacements: [analysisId, fromStatus, toStatus, actor, comment] },
  );

const count = async (table) => {
  const [row] = await sequelize.query(`SELECT COUNT(*) AS n FROM ${table}`, { type: 'SELECT' });
  return row.n;
};

beforeAll(async () => {
  await createSchema();
});

afterAll(async () => {
  await dropSchema();
});

beforeEach(async () => {
  // Fiecare test pornește curat, cu doi utilizatori și un set de date.
  await sequelize.query('DELETE FROM analyses');
  await sequelize.query('DELETE FROM datasets');
  await sequelize.query('DELETE FROM users');
  ownerId = await insertUser('ana@example.com');
  adminId = await insertUser('admin@example.com', 'admin');
  datasetId = await insertDataset('Vânzări 2026', adminId);
});

describe('migrarea analyses', () => {
  it('creează o analiză în DRAFT, cu versiunea 1', async () => {
    await insertAnalysis('Vânzări pe lună');
    const [rows] = await sequelize.query('SELECT status, version FROM analyses');

    expect(rows).toEqual([{ status: 'DRAFT', version: 1 }]);
  });

  it('respinge același nume pentru același proprietar', async () => {
    await insertAnalysis('Raport');

    await expect(insertAnalysis('Raport')).rejects.toMatchObject(sqliteError(UNIQUE));
  });

  it('acceptă același nume la proprietari diferiți', async () => {
    await insertAnalysis('Raport');

    await expect(insertAnalysis('Raport', { ownerId: adminId })).resolves.toBeDefined();
  });

  it.each(['draft', 'DELETED', ''])('respinge starea %j', async (status) => {
    await expect(insertAnalysis('A', { status })).rejects.toMatchObject(sqliteError(CHECK));
  });

  it.each(['DRAFT', 'SUBMITTED', 'PUBLISHED', 'REJECTED', 'ARCHIVED'])(
    'acceptă starea %s',
    async (status) => {
      await expect(insertAnalysis('A', { status })).resolves.toBeDefined();
    },
  );

  it.each([0, -1])('respinge versiunea %i', async (version) => {
    await expect(insertAnalysis('A', { version })).rejects.toMatchObject(sqliteError(CHECK));
  });

  it('respinge o configurație care nu e JSON valid', async () => {
    await expect(insertAnalysis('A', { config: '{nu e json' })).rejects.toMatchObject(
      sqliteError(CHECK),
    );
  });

  it('respinge un proprietar sau un set de date care nu există', async () => {
    await expect(insertAnalysis('A', { ownerId: 9999 })).rejects.toMatchObject(
      sqliteError(FOREIGN_KEY),
    );
    await expect(insertAnalysis('B', { datasetId: 9999 })).rejects.toMatchObject(
      sqliteError(FOREIGN_KEY),
    );
  });

  it('blochează ștergerea unui set de date care are analize', async () => {
    await insertAnalysis('A');

    await expect(
      sequelize.query('DELETE FROM datasets WHERE id = ?', { replacements: [datasetId] }),
    ).rejects.toMatchObject(sqliteError(FOREIGN_KEY));
  });

  it('blochează ștergerea unui utilizator care are analize', async () => {
    await insertAnalysis('A');

    await expect(
      sequelize.query('DELETE FROM users WHERE id = ?', { replacements: [ownerId] }),
    ).rejects.toMatchObject(sqliteError(FOREIGN_KEY));
  });
});

describe('migrarea analysis_transitions', () => {
  let analysisId;

  beforeEach(async () => {
    [analysisId] = await insertAnalysis('A');
  });

  it('salvează o tranziție, cu data completată automat', async () => {
    await insertTransition(analysisId, 'DRAFT', 'SUBMITTED', null, ownerId);
    const [rows] = await sequelize.query(
      'SELECT fromStatus, toStatus, createdAt FROM analysis_transitions',
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fromStatus: 'DRAFT', toStatus: 'SUBMITTED' });
    expect(rows[0].createdAt).toBeTruthy();
  });

  it.each([undefined, null, '', '   '])(
    'respinge o respingere (REJECTED) fără comentariu (%j)',
    async (comment) => {
      await expect(
        insertTransition(analysisId, 'SUBMITTED', 'REJECTED', comment ?? null),
      ).rejects.toMatchObject(sqliteError(CHECK));
    },
  );

  it('acceptă o respingere cu comentariu', async () => {
    await expect(
      insertTransition(analysisId, 'SUBMITTED', 'REJECTED', 'Metrica nu are sens'),
    ).resolves.toBeDefined();
  });

  it('respinge stări necunoscute', async () => {
    await expect(insertTransition(analysisId, 'DRAFT', 'DELETED')).rejects.toMatchObject(
      sqliteError(CHECK),
    );
    await expect(insertTransition(analysisId, 'NOPE', 'DRAFT')).rejects.toMatchObject(
      sqliteError(CHECK),
    );
  });

  it('respinge o analiză sau un utilizator care nu există', async () => {
    await expect(insertTransition(9999, 'DRAFT', 'SUBMITTED')).rejects.toMatchObject(
      sqliteError(FOREIGN_KEY),
    );
    await expect(
      insertTransition(analysisId, 'DRAFT', 'SUBMITTED', null, 9999),
    ).rejects.toMatchObject(sqliteError(FOREIGN_KEY));
  });

  it('se șterge odată cu analiza (CASCADE)', async () => {
    await insertTransition(analysisId, 'DRAFT', 'SUBMITTED', null, ownerId);
    await sequelize.query('DELETE FROM analyses WHERE id = ?', { replacements: [analysisId] });

    expect(await count('analysis_transitions')).toBe(0);
  });

  it('blochează ștergerea unui utilizator care a făcut tranziții', async () => {
    await insertTransition(analysisId, 'DRAFT', 'SUBMITTED', null, adminId);

    await expect(
      sequelize.query('DELETE FROM users WHERE id = ?', { replacements: [adminId] }),
    ).rejects.toMatchObject(sqliteError(FOREIGN_KEY));
  });
});

describe('migrarea exchange_rates', () => {
  const insertRate = (base, quote, date, rate) =>
    sequelize.query('INSERT INTO exchange_rates (base, quote, date, rate) VALUES (?, ?, ?, ?)', {
      replacements: [base, quote, date, rate],
    });

  beforeEach(async () => {
    await sequelize.query('DELETE FROM exchange_rates');
  });

  it('salvează un curs', async () => {
    await insertRate('EUR', 'RON', '2026-12-18', 4.97);
    const [rows] = await sequelize.query('SELECT base, quote, date, rate FROM exchange_rates');

    expect(rows).toEqual([{ base: 'EUR', quote: 'RON', date: '2026-12-18', rate: 4.97 }]);
  });

  it('respinge același curs (monedă, monedă, dată) de două ori', async () => {
    await insertRate('EUR', 'RON', '2026-12-18', 4.97);

    await expect(insertRate('EUR', 'RON', '2026-12-18', 5)).rejects.toMatchObject(
      sqliteError(UNIQUE),
    );
  });

  it('acceptă aceeași pereche în zile diferite', async () => {
    await insertRate('EUR', 'RON', '2026-12-17', 4.96);

    await expect(insertRate('EUR', 'RON', '2026-12-18', 4.97)).resolves.toBeDefined();
  });

  it.each([0, -4.97])('respinge cursul %d', async (rate) => {
    await expect(insertRate('EUR', 'RON', '2026-12-18', rate)).rejects.toMatchObject(
      sqliteError(CHECK),
    );
  });

  it.each(['2026-12-18T10:00', '18.12.2026', '2026-02-30', ''])(
    'respinge data %j',
    async (date) => {
      await expect(insertRate('EUR', 'RON', date, 4.97)).rejects.toMatchObject(sqliteError(CHECK));
    },
  );
});

describe('down', () => {
  it('migrările se anulează în ordine inversă, fără erori', async () => {
    await dropSchema();
    const tables = await sequelize.getQueryInterface().showAllTables();

    expect(
      tables.filter((t) =>
        ['analyses', 'analysis_transitions', 'exchange_rates', 'datasets', 'users'].includes(t),
      ),
    ).toEqual([]);

    // afterAll apelează dropSchema din nou, deci recreăm schema ca să nu eșueze.
    await createSchema();
  });
});
