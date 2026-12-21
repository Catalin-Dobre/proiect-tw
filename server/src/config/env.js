import path from 'node:path';
import dotenv from 'dotenv';

// Folderul server/, ca .env și baza de date să fie găsite indiferent de unde se pornește procesul.
export const SERVER_ROOT = path.resolve(import.meta.dirname, '..', '..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env'), quiet: true });

const ENVIRONMENTS = ['development', 'test', 'production'];
const MIN_SECRET_LENGTH = 32;
const TEST_JWT_SECRET = 'secret-de-test-folosit-doar-in-testele-automate';

// O variabilă scrisă gol în .env (de exemplu `PORT=`) înseamnă „nesetată”, deci valoarea implicită.
const present = (value) => (value === undefined || value.trim() === '' ? undefined : value.trim());

function readNodeEnv(value) {
  const nodeEnv = present(value) ?? 'development';
  if (!ENVIRONMENTS.includes(nodeEnv)) {
    throw new Error(`NODE_ENV invalid: "${value}". Valori permise: ${ENVIRONMENTS.join(', ')}.`);
  }
  return nodeEnv;
}

function readInt(name, value, fallback, { min, max }) {
  const raw = present(value);
  const number = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(
      `${name} invalid: "${value}". Trebuie să fie un întreg între ${min} și ${max}.`,
    );
  }
  return number;
}

function readDbStorage(value, nodeEnv) {
  // Testele folosesc o bază în memorie: rapidă și ștearsă la final.
  if (nodeEnv === 'test') return ':memory:';
  return path.resolve(SERVER_ROOT, present(value) ?? 'app.sqlite');
}

function readJwtSecret(value, nodeEnv) {
  // Testele au un secret fix, ca să nu depindă de .env-ul cuiva.
  if (nodeEnv === 'test') return TEST_JWT_SECRET;
  const secret = present(value);
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET lipsește sau are sub ${MIN_SECRET_LENGTH} de caractere. ` +
        'Copiați .env.example în .env și puneți un secret lung și aleatoriu.',
    );
  }
  return secret;
}

function readOrigin(value) {
  const origin = present(value) ?? 'http://localhost:5173';
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw new Error(`CLIENT_ORIGIN invalid: "${value}". Exemplu: http://localhost:5173`);
  }
  // O origine e doar schemă + gazdă + port: fără cale, ca să se potrivească cu antetul Origin.
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin.replace(/\/$/, '')) {
    throw new Error(`CLIENT_ORIGIN invalid: "${value}". Exemplu: http://localhost:5173`);
  }
  return url.origin;
}

/**
 * Citește și validează configurația dintr-o sursă de variabile (implicit process.env).
 * Aruncă o eroare clară la prima valoare greșită, ca serverul să nu pornească cu setări invalide.
 */
export function loadEnv(source = process.env) {
  const nodeEnv = readNodeEnv(source.NODE_ENV);
  const isTest = nodeEnv === 'test';

  return Object.freeze({
    nodeEnv,
    isProduction: nodeEnv === 'production',
    port: readInt('PORT', source.PORT, 3000, { min: 1, max: 65535 }),
    dbStorage: readDbStorage(source.DB_STORAGE, nodeEnv),
    jwtSecret: readJwtSecret(source.JWT_SECRET, nodeEnv),
    sessionHours: readInt('SESSION_HOURS', source.SESSION_HOURS, 8, { min: 1, max: 24 * 7 }),
    // Costul bcrypt. În teste e minim (4), ca testele să fie rapide; în rest, cel din .env.
    bcryptRounds: isTest
      ? 4
      : readInt('BCRYPT_ROUNDS', source.BCRYPT_ROUNDS, 12, { min: 10, max: 15 }),
    // Originea frontendului, singura căreia CORS îi permite cereri cu cookie.
    clientOrigin: readOrigin(source.CLIENT_ORIGIN),
    // Interfața construită (npm run build în client/), servită de Express doar în producție.
    clientDist: path.resolve(SERVER_ROOT, present(source.CLIENT_DIST) ?? '../client/dist'),
  });
}

export const env = loadEnv();
