// Configurația citită de sequelize-cli (npm run db:migrate).
// Folosește aceleași setări ca aplicația, din src/config/env.js.
import { env } from './env.js';

const config = { dialect: 'sqlite', storage: env.dbStorage, logging: false };

export default {
  development: config,
  test: config,
  production: config,
};
