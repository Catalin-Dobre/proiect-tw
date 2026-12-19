import { createApp } from './app.js';
import { sequelize } from './config/database.js';
import { env } from './config/env.js';

try {
  await sequelize.authenticate();
} catch (err) {
  console.error('Nu se poate deschide baza de date:', err.message);
  process.exit(1);
}

const server = createApp().listen(env.port, () => {
  console.log(`Serverul rulează pe http://localhost:${env.port} (${env.nodeEnv})`);
});

// Oprire curată (Ctrl+C): se închid serverul HTTP și conexiunea la baza de date.
function shutdown() {
  server.close(async () => {
    await sequelize.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
