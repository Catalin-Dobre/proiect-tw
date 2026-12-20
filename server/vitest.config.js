import { defineConfig } from 'vitest/config';

// Praguri de coverage propuse de specificație pentru codul backend scris de echipă.
const THRESHOLDS = { statements: 70, branches: 60 };

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    // Testele rulează cu NODE_ENV=test, deci cu baza de date în memorie (vezi src/config/env.js).
    env: { NODE_ENV: 'test' },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      // Tot codul din src/ intră în calcul, inclusiv fișierele pe care niciun test nu le încarcă
      // (apar cu 0%), ca lipsurile să se vadă.
      include: ['src/**/*.js'],
      // Excluderi (motivele sunt în docs/coverage.md):
      // - server.js: doar pornește procesul HTTP; logica lui e în app.js, care e testat;
      // - config/sequelize-cli.js: configurație citită doar de sequelize-cli;
      // - modules/integrations/simulatorServer.js: doar pornește simulatorul de cursuri pe un port;
      //   simulatorul în sine (rateSimulator.js) e testat prin HTTP.
      // Migrările (migrations/), seed-urile (seeders/) și testele sunt în afara src/.
      exclude: [
        'src/server.js',
        'src/config/sequelize-cli.js',
        'src/modules/integrations/simulatorServer.js',
      ],
      // Pragul se verifică pe tot backendul și, separat, pe fiecare zonă, ca un modul slab
      // testat să nu fie ascuns de media celorlalte (docs/coverage.md).
      thresholds: {
        ...THRESHOLDS,
        'src/{config,middleware,utils}/**': THRESHOLDS,
        'src/app.js': THRESHOLDS,
        'src/modules/{auth,users,health}/**': THRESHOLDS,
        'src/modules/analyses/**': THRESHOLDS,
        'src/modules/datasets/**': THRESHOLDS,
        'src/modules/integrations/**': THRESHOLDS,
        'src/seed/**': THRESHOLDS,
      },
    },
  },
});
