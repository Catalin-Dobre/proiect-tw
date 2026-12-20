// Tabela records, exact ca în docs/architecture.md.
// Indexurile sunt în migrarea următoare, ca să putem măsura înainte și după (DBP).

export async function up(queryInterface) {
  await queryInterface.sequelize.query(`
    CREATE TABLE records (
      id             INTEGER PRIMARY KEY,
      datasetId      INTEGER NOT NULL REFERENCES datasets (id) ON DELETE CASCADE,
      date           TEXT NOT NULL CHECK (date IS strftime('%Y-%m-%d', date, '+0 days')),
      region         TEXT NOT NULL,
      category       TEXT NOT NULL,
      product        TEXT NOT NULL,
      channel        TEXT NOT NULL CHECK (channel IN ('online', 'store')),
      quantity       INTEGER NOT NULL CHECK (typeof(quantity) = 'integer' AND quantity > 0),
      unitPriceCents INTEGER NOT NULL CHECK (typeof(unitPriceCents) = 'integer' AND unitPriceCents >= 0)
    )
  `);
}

export async function down(queryInterface) {
  await queryInterface.sequelize.query('DROP TABLE records');
}
