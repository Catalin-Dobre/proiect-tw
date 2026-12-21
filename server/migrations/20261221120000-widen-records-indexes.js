// Recreează indexurile pe records cu toate coloanele tabelei (docs/architecture.md, ADR 0001).
//
// Indexurile din M2 (20261219100200) aveau doar o parte din coloane. Când un filtru sau o
// grupare folosea o coloană lipsă (product, channel, sau region în indexul pe categorie),
// SQLite citea din tabel fiecare rând al setului: 450–560 ms în testul de încărcare din M3.
// Cu toate coloanele, oricare index ales este acoperitor, deci nu mai există citiri din tabel.
// Numele rămân aceleași; down() revine la definițiile din M2.

const M3 = [
  `CREATE INDEX idx_records_dataset_date
     ON records (datasetId, date, id, region, category, product, channel, quantity, unitPriceCents)`,
  `CREATE INDEX idx_records_dataset_region_date
     ON records (datasetId, region, date, id, category, product, channel, quantity, unitPriceCents)`,
  `CREATE INDEX idx_records_dataset_category_date
     ON records (datasetId, category, date, id, region, product, channel, quantity, unitPriceCents)`,
];

const M2 = [
  `CREATE INDEX idx_records_dataset_date
     ON records (datasetId, date, id, channel, quantity, unitPriceCents)`,
  `CREATE INDEX idx_records_dataset_region_date
     ON records (datasetId, region, date, id, quantity, unitPriceCents)`,
  `CREATE INDEX idx_records_dataset_category_date
     ON records (datasetId, category, date, id, quantity, unitPriceCents)`,
];

const NAMES = [
  'idx_records_dataset_date',
  'idx_records_dataset_region_date',
  'idx_records_dataset_category_date',
];

// Ștergerea și recrearea se fac într-o tranzacție: dacă o instrucțiune eșuează,
// baza rămâne cu indexurile vechi, nu fără indexuri.
async function replaceIndexes(queryInterface, definitions) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    for (const name of NAMES) {
      await queryInterface.sequelize.query(`DROP INDEX IF EXISTS ${name}`, { transaction });
    }
    for (const sql of definitions) {
      await queryInterface.sequelize.query(sql, { transaction });
    }
  });
}

export async function up(queryInterface) {
  await replaceIndexes(queryInterface, M3);
}

export async function down(queryInterface) {
  await replaceIndexes(queryInterface, M2);
}
