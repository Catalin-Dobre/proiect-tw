import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sequelize } from '../../src/config/database.js';

// Helper comun pentru testele de integrare: construiește schema reală (toate migrările din
// server/migrations/, în ordinea timestamp-ului) în baza de date din memorie.
// Fiecare fișier de test are propria bază în memorie, deci testele nu se influențează.

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, '..', '..', 'migrations');

async function loadMigrations() {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.js')).sort();
  return Promise.all(files.map((f) => import(pathToFileURL(path.join(MIGRATIONS_DIR, f)).href)));
}

export async function migrateUp() {
  const queryInterface = sequelize.getQueryInterface();
  for (const migration of await loadMigrations()) {
    await migration.up(queryInterface, sequelize.constructor);
  }
}

export async function migrateDown() {
  const queryInterface = sequelize.getQueryInterface();
  for (const migration of (await loadMigrations()).reverse()) {
    await migration.down(queryInterface, sequelize.constructor);
  }
}
