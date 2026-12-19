import path from 'node:path';
import dotenv from 'dotenv';

// Folderul server/, ca .env și baza de date să fie găsite indiferent de unde se pornește procesul.
export const SERVER_ROOT = path.resolve(import.meta.dirname, '..', '..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env'), quiet: true });

const ENVIRONMENTS = ['development', 'test', 'production'];

function readPort(value) {
  const port = Number(value ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT invalid: "${value}". Trebuie să fie un număr între 1 și 65535.`);
  }
  return port;
}

function readNodeEnv(value) {
  const nodeEnv = value ?? 'development';
  if (!ENVIRONMENTS.includes(nodeEnv)) {
    throw new Error(`NODE_ENV invalid: "${value}". Valori permise: ${ENVIRONMENTS.join(', ')}.`);
  }
  return nodeEnv;
}

function readDbStorage(value, nodeEnv) {
  // Testele folosesc o bază în memorie: rapidă și ștearsă la final.
  if (nodeEnv === 'test') return ':memory:';
  return path.resolve(SERVER_ROOT, value ?? 'app.sqlite');
}

const nodeEnv = readNodeEnv(process.env.NODE_ENV);

export const env = Object.freeze({
  nodeEnv,
  port: readPort(process.env.PORT),
  dbStorage: readDbStorage(process.env.DB_STORAGE, nodeEnv),
});
