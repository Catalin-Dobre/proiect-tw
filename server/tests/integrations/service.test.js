import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sequelize } from '../../src/config/database.js';
import { convertCents, getRate } from '../../src/modules/integrations/ratesService.js';
import { createSchema, dropSchema } from '../analyses/helpers/schema.js';

const config = { baseUrl: 'http://rates.test', timeoutMs: 100, retries: 1, retryDelayMs: 0 };
const now = () => new Date('2026-06-15T10:00:00Z');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

const okFetch = (rate = 4.97) => vi.fn().mockImplementation(async () => json({ rate }));
const downFetch = () => vi.fn().mockImplementation(async () => json({}, 500));
const deps = (fetchFn) => ({ fetchFn, config, now });

const cacheRows = () =>
  sequelize.query('SELECT base, quote, date, rate FROM exchange_rates ORDER BY date', {
    type: 'SELECT',
  });
const seed = (base, quote, date, rate) =>
  sequelize.query('INSERT INTO exchange_rates (base, quote, date, rate) VALUES (?, ?, ?, ?)', {
    replacements: [base, quote, date, rate],
  });

beforeAll(createSchema);
afterAll(dropSchema);
beforeEach(() => sequelize.query('DELETE FROM exchange_rates'));

describe('getRate: cache și apel extern', () => {
  it('prima cerere merge la serviciu și salvează cursul în cache', async () => {
    const fetchFn = okFetch(4.97);

    const result = await getRate({ base: 'EUR', quote: 'RON', date: '2026-03-14' }, deps(fetchFn));

    expect(result).toEqual({
      base: 'EUR',
      quote: 'RON',
      date: '2026-03-14',
      rate: 4.97,
      source: 'live',
    });
    expect(await cacheRows()).toEqual([
      { base: 'EUR', quote: 'RON', date: '2026-03-14', rate: 4.97 },
    ]);
  });

  it('a doua cerere vine din cache, fără apel extern', async () => {
    const fetchFn = okFetch();
    const query = { base: 'EUR', quote: 'RON', date: '2026-03-14' };

    await getRate(query, deps(fetchFn));
    const second = await getRate(query, deps(fetchFn));

    expect(second.source).toBe('cache');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('cursul din cache are prioritate chiar dacă serviciul e căzut', async () => {
    await seed('EUR', 'RON', '2026-03-14', 4.9);

    const result = await getRate(
      { base: 'EUR', quote: 'RON', date: '2026-03-14' },
      deps(downFetch()),
    );

    expect(result).toMatchObject({ rate: 4.9, source: 'cache' });
  });

  it('fără dată folosește ziua curentă și o salvează sub ea', async () => {
    const fetchFn = okFetch(1.08);

    const result = await getRate({ base: 'EUR', quote: 'USD' }, deps(fetchFn));

    expect(result).toMatchObject({ date: '2026-06-15', rate: 1.08, source: 'live' });
    expect(String(fetchFn.mock.calls[0][0])).not.toContain('date=');
  });

  it('perechile sunt separate: EUR->RON nu folosește cursul RON->EUR', async () => {
    await seed('EUR', 'RON', '2026-03-14', 4.9);
    const fetchFn = okFetch(0.2);

    const result = await getRate({ base: 'RON', quote: 'EUR', date: '2026-03-14' }, deps(fetchFn));

    expect(result).toMatchObject({ rate: 0.2, source: 'live' });
  });

  it('aceeași monedă: curs 1, fără apel extern și fără cache', async () => {
    const fetchFn = okFetch();

    const result = await getRate({ base: 'EUR', quote: 'EUR', date: '2026-03-14' }, deps(fetchFn));

    expect(result.rate).toBe(1);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await cacheRows()).toEqual([]);
  });

  it('un răspuns duplicat (două cereri care scriu același curs) nu dă eroare', async () => {
    const query = { base: 'EUR', quote: 'GBP', date: '2026-03-14' };
    // Simulăm cursa: între citirea cache-ului și scriere, altcineva a scris deja cursul.
    const fetchFn = vi.fn().mockImplementation(async () => {
      await seed('EUR', 'GBP', '2026-03-14', 0.85);
      return json({ rate: 0.85 });
    });

    const result = await getRate(query, deps(fetchFn));

    expect(result).toMatchObject({ rate: 0.85, source: 'live' });
    expect(await cacheRows()).toHaveLength(1);
  });
});

describe('getRate: serviciul extern nu răspunde', () => {
  it('cache gol → 502 EXTERNAL_SERVICE_ERROR', async () => {
    await expect(
      getRate({ base: 'EUR', quote: 'RON', date: '2026-03-14' }, deps(downFetch())),
    ).rejects.toMatchObject({ code: 'EXTERNAL_SERVICE_ERROR', status: 502 });
  });

  it('folosește cel mai recent curs mai vechi din cache și îl marchează stale-cache', async () => {
    await seed('EUR', 'RON', '2026-03-10', 4.8);
    await seed('EUR', 'RON', '2026-03-12', 4.85);
    await seed('EUR', 'RON', '2026-03-20', 5.0);

    const result = await getRate(
      { base: 'EUR', quote: 'RON', date: '2026-03-14' },
      deps(downFetch()),
    );

    expect(result).toEqual({
      base: 'EUR',
      quote: 'RON',
      date: '2026-03-12',
      rate: 4.85,
      source: 'stale-cache',
    });
  });

  it('nu folosește un curs mai nou decât data cerută', async () => {
    await seed('EUR', 'RON', '2026-03-20', 5.0);

    await expect(
      getRate({ base: 'EUR', quote: 'RON', date: '2026-03-14' }, deps(downFetch())),
    ).rejects.toMatchObject({ code: 'EXTERNAL_SERVICE_ERROR' });
  });

  it('un răspuns stricat de la serviciu nu ajunge în cache', async () => {
    const fetchFn = vi.fn().mockImplementation(async () => json({ rate: -3 }));

    await expect(
      getRate({ base: 'EUR', quote: 'RON', date: '2026-03-14' }, deps(fetchFn)),
    ).rejects.toMatchObject({ code: 'EXTERNAL_SERVICE_ERROR' });
    expect(await cacheRows()).toEqual([]);
  });
});

describe('getRate: validare', () => {
  const bad = (query, field) =>
    getRate(query, deps(okFetch())).catch((error) => {
      expect(error).toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
      expect(error.details.map((d) => d.field)).toContain(field);
      return 'ok';
    });

  it.each([
    [{ base: 'XXX', quote: 'RON' }, 'base'],
    [{ base: 'EUR', quote: undefined }, 'quote'],
    [{ base: 'eur', quote: 'RON' }, 'base'],
    [{ base: 'EUR', quote: 'RON', date: '14-03-2026' }, 'date'],
    [{ base: 'EUR', quote: 'RON', date: '2026-02-30' }, 'date'],
    [{ base: 'EUR', quote: 'RON', date: '2026-06-16' }, 'date'],
    [{ base: 'EUR', quote: 'RON', date: ['2026-03-14'] }, 'date'],
    [{ base: ['EUR'], quote: 'RON' }, 'base'],
  ])('%j este refuzat (câmpul %s)', async (query, field) => {
    expect(await bad(query, field)).toBe('ok');
  });

  it('ziua de azi este permisă', async () => {
    const result = await getRate(
      { base: 'EUR', quote: 'RON', date: '2026-06-15' },
      deps(okFetch()),
    );

    expect(result.date).toBe('2026-06-15');
  });

  it('colectează toate erorile deodată', async () => {
    const error = await getRate({ base: 'X', quote: 'Y', date: 'z' }, deps(okFetch())).catch(
      (e) => e,
    );

    expect(error.details).toHaveLength(3);
  });

  it('valori ostile nu ajung la baza de date și nu produc 500', async () => {
    const error = await getRate(
      { base: "EUR'; DROP TABLE exchange_rates;--", quote: 'RON' },
      deps(okFetch()),
    ).catch((e) => e);

    expect(error).toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(cacheRows()).resolves.toEqual([]);
  });
});

describe('convertCents', () => {
  it.each([
    [10000, 4.97, 49700],
    [1, 4.97, 5],
    [1, 0.4, 0],
    [999, 0.85, 849],
    [0, 4.97, 0],
    [-1000, 1.08, -1080],
  ])('%i bani × %f = %i', (amount, rate, expected) => {
    expect(convertCents(amount, rate)).toBe(expected);
  });

  it.each([[1.5], ['100'], [NaN], [undefined]])('suma %j nu e acceptată', (amount) => {
    expect(() => convertCents(amount, 2)).toThrow(TypeError);
  });

  it.each([[0], [-1], [NaN], ['2'], [Infinity]])('cursul %j nu e acceptat', (rate) => {
    expect(() => convertCents(100, rate)).toThrow(TypeError);
  });
});
