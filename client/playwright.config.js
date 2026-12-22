import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// npm run e2e: pornește singur un server cu o bază nouă și Vite, pe porturi separate de cele de
// dezvoltare, apoi rulează testele din e2e/.
// Pentru o aplicație deja pornită (de exemplu în producție), se dă adresa ei:
//   $env:E2E_BASE_URL='http://localhost:3000'; npm run e2e
const API_PORT = 3100;
const CLIENT_PORT = 5174;
const LOCAL_URL = `http://localhost:${CLIENT_PORT}`;

// Testele citesc parola conturilor seed din SEED_PASSWORD. Vine din mediu sau din server/.env.
const envFile = path.resolve(import.meta.dirname, '../server/.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Procesele în care rulează testele moștenesc variabilele puse aici.
process.env.E2E_BASE_URL ||= LOCAL_URL;
const startsApp = process.env.E2E_BASE_URL === LOCAL_URL;
if (startsApp) {
  // Pe o clonă fără server/.env, valorile se generează la fiecare rulare.
  process.env.SEED_PASSWORD ||= randomBytes(12).toString('base64url');
  process.env.JWT_SECRET ||= randomBytes(48).toString('base64url');
}

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // Testele folosesc aceeași bază și aceleași conturi, deci rulează pe rând.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL,
    locale: 'ro-RO',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: startsApp
    ? [
        {
          name: 'server',
          command: 'node e2e/startServer.js',
          url: `http://localhost:${API_PORT}/api/health`,
          env: { NODE_ENV: 'development', PORT: String(API_PORT), CLIENT_ORIGIN: LOCAL_URL },
          reuseExistingServer: false,
          timeout: 120_000,
        },
        {
          name: 'client',
          command: `npm run dev -- --port ${CLIENT_PORT} --strictPort`,
          url: LOCAL_URL,
          env: { API_TARGET: `http://localhost:${API_PORT}` },
          reuseExistingServer: false,
        },
      ]
    : undefined,
});
