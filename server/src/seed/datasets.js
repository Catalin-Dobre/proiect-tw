import { sequelize } from '../config/database.js';
import { Dataset, Record } from '../modules/datasets/dataset.model.js';
import { generateRecords, inBatches } from './generator.js';

// Seturile pentru benchmark-ul DBP: unul mare, interogat, și unul mai mic,
// ca indexurile să trebuiască să separe rândurile după datasetId.
export const DEFAULT_DATASETS = Object.freeze([
  {
    name: 'Vanzari retail 2023-2025',
    description: 'Vanzari sintetice, generate cu seed fix',
    source: 'seed',
    currency: 'RON',
    seed: 20_261_219,
    count: 100_000,
  },
  {
    name: 'Vanzari retail - set mic',
    description: 'Set secundar pentru benchmark',
    source: 'seed',
    currency: 'EUR',
    seed: 7,
    count: 20_000,
  },
]);

export const BATCH_SIZE = 1_000;

// Creează un set de date și rândurile lui, într-o singură tranzacție.
// Dacă un set cu același nume există, îl înlocuiește, deci rularea repetată
// nu dublează datele. Un set cu analize atașate nu se șterge (RESTRICT).
export async function seedDataset(spec, createdBy) {
  return sequelize.transaction(async (transaction) => {
    await removeDatasets([spec.name], transaction);

    const dataset = await Dataset.create(
      {
        name: spec.name,
        description: spec.description,
        source: spec.source,
        currency: spec.currency,
        createdBy,
      },
      { transaction },
    );

    // startDate și endDate sunt opționale (implicit 2023–2025); testele folosesc intervale
    // scurte, ca să aibă multe valori egale la sortare.
    const rows = generateRecords({
      seed: spec.seed,
      count: spec.count,
      datasetId: dataset.id,
      startDate: spec.startDate,
      endDate: spec.endDate,
    });
    let inserted = 0;
    for (const batch of inBatches(rows, BATCH_SIZE)) {
      await Record.bulkCreate(batch, { transaction, validate: false });
      inserted += batch.length;
    }

    // rowCount se actualizează în aceeași tranzacție cu inserarea.
    await dataset.update({ rowCount: inserted }, { transaction });
    return dataset;
  });
}

export async function seedDatasets(createdBy, specs = DEFAULT_DATASETS) {
  const result = [];
  for (const spec of specs) {
    result.push(await seedDataset(spec, createdBy));
  }
  return result;
}

// Șterge seturile cu numele date, împreună cu rândurile lor.
// Rândurile se șterg explicit, nu doar prin CASCADE, ca ștergerea să nu depindă
// de PRAGMA foreign_keys.
export async function removeDatasets(names, transaction) {
  const old = await Dataset.findAll({ where: { name: names }, attributes: ['id'], transaction });
  const ids = old.map((dataset) => dataset.id);
  if (ids.length === 0) return 0;
  await Record.destroy({ where: { datasetId: ids }, transaction });
  return Dataset.destroy({ where: { id: ids }, transaction });
}
