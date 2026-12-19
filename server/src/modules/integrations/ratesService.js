import { sequelize } from '../../config/database.js';
import { AppError } from '../../utils/AppError.js';
import { fetchRate } from './frankfurterClient.js';
import { CURRENCIES, readRatesConfig } from './ratesConfig.js';

// Cursul valutar cu cache în tabela exchange_rates:
//   1. dacă există în cache pentru (base, quote, date) -> îl folosim, fără apel extern;
//   2. altfel cerem serviciului extern și salvăm răspunsul;
//   3. dacă serviciul nu răspunde, folosim cel mai recent curs din cache (mai vechi sau egal cu data cerută);
//   4. dacă nici cache-ul nu are nimic -> 502 EXTERNAL_SERVICE_ERROR.

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const todayUtc = (now) => now().toISOString().slice(0, 10);

function isRealDate(value) {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validateQuery({ base, quote, date }, today) {
  const details = [];
  if (!CURRENCIES.includes(base)) {
    details.push({
      field: 'base',
      message: `Moneda trebuie să fie una dintre: ${CURRENCIES.join(', ')}`,
    });
  }
  if (!CURRENCIES.includes(quote)) {
    details.push({
      field: 'quote',
      message: `Moneda trebuie să fie una dintre: ${CURRENCIES.join(', ')}`,
    });
  }
  if (date !== undefined) {
    if (typeof date !== 'string' || !isRealDate(date)) {
      details.push({ field: 'date', message: 'Data trebuie să fie reală, în formatul YYYY-MM-DD' });
    } else if (date > today) {
      details.push({ field: 'date', message: 'Data nu poate fi în viitor' });
    }
  }
  if (details.length) throw new AppError('VALIDATION_ERROR', 'Parametri invalizi', details);
}

async function readCache(base, quote, date) {
  const [row] = await sequelize.query(
    'SELECT rate FROM exchange_rates WHERE base = ? AND quote = ? AND date = ?',
    { replacements: [base, quote, date], type: 'SELECT' },
  );
  return row?.rate ?? null;
}

async function readLatestCacheUpTo(base, quote, date) {
  const [row] = await sequelize.query(
    'SELECT date, rate FROM exchange_rates WHERE base = ? AND quote = ? AND date <= ? ORDER BY date DESC LIMIT 1',
    { replacements: [base, quote, date], type: 'SELECT' },
  );
  return row ?? null;
}

// INSERT OR IGNORE: dacă serviciul trimite același curs de două ori sau două cereri ajung în același
// timp, a doua scriere nu dă eroare (UNIQUE) și nu strică nimic.
async function writeCache(base, quote, date, rate) {
  await sequelize.query(
    'INSERT OR IGNORE INTO exchange_rates (base, quote, date, rate) VALUES (?, ?, ?, ?)',
    { replacements: [base, quote, date, rate] },
  );
}

/**
 * @param {{ base: string, quote: string, date?: string }} query  fără date = cel mai recent curs
 * @param {{ fetchFn?: typeof fetch, config?: object, now?: () => Date }} [deps]
 * @returns {Promise<{ base: string, quote: string, date: string, rate: number, source: 'cache' | 'live' | 'stale-cache' }>}
 */
export async function getRate(query, deps = {}) {
  const now = deps.now ?? (() => new Date());
  const today = todayUtc(now);
  validateQuery(query, today);

  const { base, quote } = query;
  const date = query.date ?? today;

  // Aceeași monedă: cursul e 1, fără cache și fără apel extern.
  if (base === quote) return { base, quote, date, rate: 1, source: 'cache' };

  const cached = await readCache(base, quote, date);
  if (cached !== null) return { base, quote, date, rate: cached, source: 'cache' };

  try {
    const config = deps.config ?? readRatesConfig();
    // Pentru „cel mai recent” nu trimitem data: serviciul răspunde cu ultimul curs publicat.
    const live = await fetchRate(
      { base, quote, date: query.date },
      { fetchFn: deps.fetchFn, config },
    );
    await writeCache(base, quote, date, live.rate);
    return { base, quote, date, rate: live.rate, source: 'live' };
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'EXTERNAL_SERVICE_ERROR') throw error;
    const fallback = await readLatestCacheUpTo(base, quote, date);
    if (!fallback) throw error;
    return { base, quote, date: fallback.date, rate: fallback.rate, source: 'stale-cache' };
  }
}

/**
 * Convertește o sumă în subunități (bani) cu un curs, rotunjind la subunitatea cea mai apropiată.
 * Folosită de exportul CSV al lui Vali: totalul original rămâne în fișier, iar cel convertit se rotunjește o singură dată.
 */
export function convertCents(amountCents, rate) {
  if (!Number.isInteger(amountCents)) throw new TypeError('amountCents trebuie să fie întreg');
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    throw new TypeError('rate trebuie să fie un număr pozitiv');
  }
  return Math.round(amountCents * rate);
}
