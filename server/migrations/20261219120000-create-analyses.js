// Tabela analyses, conform docs/architecture.md.
// Timestamp-ul e mai mare decât al migrărilor users (090000) și datasets (100000), pentru că are
// chei străine către ambele. Ordinea cerută: users -> datasets -> records -> analyses -> analysis_transitions.
// SQL direct, pentru că createTable din Sequelize nu poate exprima constrângerile CHECK.

export async function up(queryInterface) {
  await queryInterface.sequelize.query(`
    CREATE TABLE analyses (
      id        INTEGER PRIMARY KEY,
      ownerId   INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
      datasetId INTEGER NOT NULL REFERENCES datasets (id) ON DELETE RESTRICT,
      name      TEXT NOT NULL,
      config    TEXT NOT NULL CHECK (json_valid(config)),
      status    TEXT NOT NULL DEFAULT 'DRAFT'
                CHECK (status IN ('DRAFT', 'SUBMITTED', 'PUBLISHED', 'REJECTED', 'ARCHIVED')),
      version   INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
      UNIQUE (ownerId, name)
    )
  `);
}

export async function down(queryInterface) {
  await queryInterface.dropTable('analyses');
}
