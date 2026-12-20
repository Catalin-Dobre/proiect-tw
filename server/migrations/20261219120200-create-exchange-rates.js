// Tabela exchange_rates: cache pentru cursurile valutare de la serviciul extern (docs/architecture.md).
// Nu are chei străine, deci poate rula oricând; o punem după tabelele analizelor.
// SQL direct, pentru că createTable din Sequelize nu poate exprima constrângerile CHECK.

export async function up(queryInterface) {
  await queryInterface.sequelize.query(`
    CREATE TABLE exchange_rates (
      id    INTEGER PRIMARY KEY,
      base  TEXT NOT NULL,
      quote TEXT NOT NULL,
      date  TEXT NOT NULL CHECK (date IS strftime('%Y-%m-%d', date, '+0 days')),
      rate  REAL NOT NULL CHECK (rate > 0),
      UNIQUE (base, quote, date)
    )
  `);
}

export async function down(queryInterface) {
  await queryInterface.dropTable('exchange_rates');
}
