// Setările integrării cu API-ul de cursuri valutare. Se citesc din variabilele de mediu (.env),
// cu valori implicite sigure. Primesc obiectul de mediu ca parametru, ca testele să nu depindă de process.env.

export const CURRENCIES = Object.freeze(['EUR', 'RON', 'USD', 'GBP']);

const DEFAULT_BASE_URL = 'https://api.frankfurter.dev';

function readInteger(value, fallback, { min, max, name }) {
  if (value === undefined || value === '') return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(
      `${name} invalid: "${value}". Trebuie să fie un întreg între ${min} și ${max}.`,
    );
  }
  return number;
}

function readBaseUrl(value) {
  const raw = value ?? DEFAULT_BASE_URL;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`RATES_API_URL invalid: "${raw}". Trebuie să fie o adresă http(s) completă.`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`RATES_API_URL invalid: "${raw}". Trebuie să înceapă cu http:// sau https://.`);
  }
  return url.origin;
}

/**
 * RATES_API_URL          adresa serviciului (implicit Frankfurter; pentru simulator: http://localhost:4010)
 * RATES_TIMEOUT_MS       cât așteptăm un răspuns, per încercare (implicit 3000)
 * RATES_RETRIES          câte reîncercări după prima încercare (implicit 2, maxim 5)
 * RATES_RETRY_DELAY_MS   pauza dintre încercări (implicit 200)
 */
export function readRatesConfig(source = process.env) {
  return Object.freeze({
    baseUrl: readBaseUrl(source.RATES_API_URL),
    timeoutMs: readInteger(source.RATES_TIMEOUT_MS, 3000, {
      min: 50,
      max: 30000,
      name: 'RATES_TIMEOUT_MS',
    }),
    retries: readInteger(source.RATES_RETRIES, 2, { min: 0, max: 5, name: 'RATES_RETRIES' }),
    retryDelayMs: readInteger(source.RATES_RETRY_DELAY_MS, 200, {
      min: 0,
      max: 5000,
      name: 'RATES_RETRY_DELAY_MS',
    }),
  });
}
