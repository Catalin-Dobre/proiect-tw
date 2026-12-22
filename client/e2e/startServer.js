// Pornit de playwright.config.js: creează o bază nouă doar pentru E2E, apoi pornește serverul.
// Fiecare rulare începe cu aceleași date, iar baza de dezvoltare (app.sqlite) nu e atinsă.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const SERVER_DIR = path.resolve(import.meta.dirname, '../../server');
const DATA_DIR = path.join(import.meta.dirname, '.data');

rmSync(DATA_DIR, { recursive: true, force: true });
mkdirSync(DATA_DIR);
process.env.DB_STORAGE = path.join(DATA_DIR, 'e2e.sqlite');

const sequelizeCli = path.join(SERVER_DIR, 'node_modules/sequelize-cli/lib/sequelize');
for (const command of ['db:migrate', 'db:seed:all']) {
  execFileSync(process.execPath, [sequelizeCli, command], {
    cwd: SERVER_DIR,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

await import('../../server/src/server.js');
