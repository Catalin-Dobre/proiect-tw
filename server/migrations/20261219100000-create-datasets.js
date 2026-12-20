// Tabela datasets, exact ca în docs/architecture.md.
// Depinde de tabela users (migrarea lui Catalin, care trebuie să ruleze înainte).
// CHECK-urile se scriu în SQL direct: createTable din Sequelize nu le suportă.

export async function up(queryInterface) {
  await queryInterface.sequelize.query(`
    CREATE TABLE datasets (
      id          INTEGER PRIMARY KEY,
      name        TEXT NOT NULL UNIQUE,
      description TEXT,
      source      TEXT,
      currency    TEXT NOT NULL CHECK (currency IN ('EUR', 'RON', 'USD', 'GBP')),
      rowCount    INTEGER NOT NULL DEFAULT 0 CHECK (rowCount >= 0),
      createdBy   INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT
    )
  `);
}

export async function down(queryInterface) {
  await queryInterface.sequelize.query('DROP TABLE datasets');
}
