import { sequelize } from '../../../src/config/database.js';
import * as users from '../../../migrations/20261219090000-create-users.js';
import * as analyses from '../../../migrations/20261219120000-create-analyses.js';
import * as transitions from '../../../migrations/20261219120100-create-analysis-transitions.js';
import * as exchangeRates from '../../../migrations/20261219120200-create-exchange-rates.js';

// Tabela datasets, copiată din docs/architecture.md.
// Provizoriu: o înlocuim cu migrarea lui Vali când ajunge în repo. Analizele au nevoie de ea
// pentru cheia străină datasetId.
const DATASETS_DDL = `
  CREATE TABLE datasets (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE,
    description TEXT,
    source      TEXT,
    currency    TEXT NOT NULL CHECK (currency IN ('EUR', 'RON', 'USD', 'GBP')),
    rowCount    INTEGER NOT NULL DEFAULT 0 CHECK (rowCount >= 0),
    createdBy   INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT
  )
`;

const qi = sequelize.getQueryInterface();

// Creează schema necesară analizelor, în ordinea cheilor străine.
export async function createSchema() {
  await users.up(qi);
  await sequelize.query(DATASETS_DDL);
  await analyses.up(qi);
  await transitions.up(qi);
  await exchangeRates.up(qi);
}

// Șterge schema, în ordinea inversă.
export async function dropSchema() {
  await exchangeRates.down(qi);
  await transitions.down(qi);
  await analyses.down(qi);
  await qi.dropTable('datasets');
  await users.down(qi);
}

export async function insertUser(email, role = 'analyst') {
  const [id] = await sequelize.query(
    'INSERT INTO users (email, passwordHash, role) VALUES (?, ?, ?)',
    { replacements: [email, 'hash', role], type: 'INSERT' },
  );
  return id;
}

export async function insertDataset(name, createdBy, currency = 'EUR') {
  const [id] = await sequelize.query(
    'INSERT INTO datasets (name, currency, createdBy) VALUES (?, ?, ?)',
    { replacements: [name, currency, createdBy], type: 'INSERT' },
  );
  return id;
}
