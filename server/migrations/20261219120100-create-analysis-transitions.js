// Tabela analysis_transitions (istoricul tranzițiilor unei analize), conform docs/architecture.md.
// Istoricul e append-only: aplicația doar adaugă rânduri. Se șterge numai odată cu analiza (CASCADE).
// SQL direct, pentru că createTable din Sequelize nu poate exprima constrângerile CHECK.

export async function up(queryInterface) {
  await queryInterface.sequelize.query(`
    CREATE TABLE analysis_transitions (
      id         INTEGER PRIMARY KEY,
      analysisId INTEGER NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
      fromStatus TEXT NOT NULL
                 CHECK (fromStatus IN ('DRAFT', 'SUBMITTED', 'PUBLISHED', 'REJECTED', 'ARCHIVED')),
      toStatus   TEXT NOT NULL
                 CHECK (toStatus IN ('DRAFT', 'SUBMITTED', 'PUBLISHED', 'REJECTED', 'ARCHIVED')),
      actorId    INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
      comment    TEXT,
      createdAt  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK (toStatus <> 'REJECTED' OR length(trim(coalesce(comment, ''))) > 0)
    )
  `);
}

export async function down(queryInterface) {
  await queryInterface.dropTable('analysis_transitions');
}
