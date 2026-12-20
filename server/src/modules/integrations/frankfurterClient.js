import { AppError } from '../../utils/AppError.js';

// Clientul HTTP pentru Frankfurter (v2): GET {baseUrl}/v2/rate/{base}/{quote}[?date=YYYY-MM-DD].
// Are timeout pe fiecare încercare și un număr limitat de reîncercări, doar pentru erori care
// pot trece de la sine (rețea, timeout, 429, 5xx). Erorile 4xx înseamnă că cererea e greșită: nu se repetă.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const unavailable = (reason) =>
  new AppError('EXTERNAL_SERVICE_ERROR', 'Serviciul de cursuri valutare nu este disponibil', [
    { message: reason },
  ]);

// Scoate cursul din răspuns. Acceptă și forma veche (v1): { date, rates: { QUOTE: număr } }.
function parseBody(body, quote) {
  const rate = body?.rate ?? body?.rates?.[quote];
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    throw unavailable('Răspuns neașteptat de la serviciul de cursuri');
  }
  const date =
    typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
  return { rate, date };
}

async function attempt(url, { fetchFn, timeoutMs }, quote) {
  let response;
  try {
    response = await fetchFn(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return { retry: true, error: unavailable(timedOut ? 'Timeout' : 'Eroare de rețea') };
  }

  if (response.status === 429 || response.status >= 500) {
    return { retry: true, error: unavailable(`Serviciul a răspuns cu ${response.status}`) };
  }
  if (!response.ok) {
    return { retry: false, error: unavailable(`Serviciul a respins cererea (${response.status})`) };
  }

  try {
    return { value: parseBody(await response.json(), quote) };
  } catch (error) {
    // Un răspuns 200 fără JSON valid arată de obicei o problemă trecătoare, deci se reîncearcă.
    return {
      retry: !(error instanceof AppError),
      error: error instanceof AppError ? error : unavailable('JSON invalid'),
    };
  }
}

/**
 * @param {{ base: string, quote: string, date?: string }} query
 * @param {{ fetchFn?: typeof fetch, config: import('./ratesConfig.js').readRatesConfig }} deps
 * @returns {Promise<{ rate: number, date: string | null }>} date = data raportată de serviciu, dacă există
 */
export async function fetchRate({ base, quote, date }, { fetchFn = fetch, config }) {
  const url = new URL(`/v2/rate/${base}/${quote}`, config.baseUrl);
  if (date) url.searchParams.set('date', date);

  let last;
  for (let tryNumber = 0; tryNumber <= config.retries; tryNumber += 1) {
    if (tryNumber > 0 && config.retryDelayMs > 0) await sleep(config.retryDelayMs);
    const result = await attempt(url, { fetchFn, timeoutMs: config.timeoutMs }, quote);
    if (result.value) return result.value;
    last = result.error;
    if (!result.retry) break;
  }
  throw last;
}
