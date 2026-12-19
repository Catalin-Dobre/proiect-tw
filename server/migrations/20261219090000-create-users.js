// Tabela users, conform docs/architecture.md.
// Timestamp-ul e mai mic decât 20261219100000, ca migrarea să ruleze înaintea tabelei datasets.
// SQL direct, pentru că createTable din Sequelize nu poate exprima constrângerile CHECK și COLLATE.

export async function up(queryInterface) {
  await queryInterface.sequelize.query(`
    CREATE TABLE users (
      id           INTEGER PRIMARY KEY,
      email        TEXT NOT NULL COLLATE NOCASE UNIQUE,
      passwordHash TEXT NOT NULL,
      role         TEXT NOT NULL DEFAULT 'analyst' CHECK (role IN ('analyst', 'admin')),
      createdAt    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

export async function down(queryInterface) {
  await queryInterface.dropTable('users');
}
