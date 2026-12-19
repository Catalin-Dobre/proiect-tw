import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    // Testele rulează cu NODE_ENV=test, deci cu baza de date în memorie (vezi src/config/env.js).
    env: { NODE_ENV: 'test' },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      include: ['src/**/*.js'],
      // Excluderi documentate (cerință din specificație):
      // - server.js: doar pornește procesul, fără logică de testat;
      // - config/sequelize-cli.js: configurație citită doar de sequelize-cli.
      // Migrările sunt în afara src/, deci nu intră în calcul.
      exclude: ['src/server.js', 'src/config/sequelize-cli.js'],
    },
  },
});
