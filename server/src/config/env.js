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

const MIN_SECRET_LENGTH = 32;

function readJwtSecret(value, nodeEnv) {
  // Testele au un secret fix, ca să nu depindă de .env-ul cuiva.
  if (nodeEnv === 'test') return 'secret-de-test-folosit-doar-in-testele-automate';
  if (!value || value.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET lipsește sau are sub ${MIN_SECRET_LENGTH} de caractere. ` +
        'Copiați .env.example în .env și puneți un secret lung și aleatoriu.',
    );
  }
  return value;
}

function readPositiveInt(name, value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const number = Number(value ?? fallback);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(
      `${name} invalid: "${value}". Trebuie să fie un întreg între ${min} și ${max}.`,
    );
  }
  return number;
}

const nodeEnv = readNodeEnv(process.env.NODE_ENV);

export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: readPort(process.env.PORT),
  dbStorage: readDbStorage(process.env.DB_STORAGE, nodeEnv),
  jwtSecret: readJwtSecret(process.env.JWT_SECRET, nodeEnv),
  sessionHours: readPositiveInt('SESSION_HOURS', process.env.SESSION_HOURS, 8, { max: 24 * 7 }),
  // Costul bcrypt. În teste e minim (4), ca testele să fie rapide; în rest, cel din .env.
  bcryptRounds:
    nodeEnv === 'test'
      ? 4
      : readPositiveInt('BCRYPT_ROUNDS', process.env.BCRYPT_ROUNDS, 12, { min: 10, max: 15 }),
  // Originea frontendului, singura căreia CORS îi permite cereri cu cookie.
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
});
