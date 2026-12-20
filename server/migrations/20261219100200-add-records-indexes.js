// Indexurile candidate pentru records, din docs/architecture.md.
// Sunt separate de crearea tabelei, ca benchmark-ul DBP să poată rula
// o dată fără ele și o dată cu ele. Lista finală se stabilește după M2.

const INDEXES = [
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

export async function up(queryInterface) {
  for (const sql of INDEXES) {
    await queryInterface.sequelize.query(sql);
  }
}

export async function down(queryInterface) {
  for (const name of NAMES) {
    await queryInterface.sequelize.query(`DROP INDEX ${name}`);
  }
}
