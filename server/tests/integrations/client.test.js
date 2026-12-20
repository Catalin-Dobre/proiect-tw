import { describe, expect, it, vi } from 'vitest';
import { fetchRate } from '../../src/modules/integrations/frankfurterClient.js';

const config = { baseUrl: 'http://rates.test', timeoutMs: 100, retries: 2, retryDelayMs: 0 };

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const run = (fetchFn, overrides = {}) =>
  fetchRate({ base: 'EUR', quote: 'RON' }, { fetchFn, config: { ...config, ...overrides } });
const unavailable = { name: 'AppError', code: 'EXTERNAL_SERVICE_ERROR', status: 502 };

describe('fetchRate', () => {
  it('cere adresa corectă, cu data când există', async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({ rate: 4.97, date: '2026-03-14' }));

    await fetchRate({ base: 'EUR', quote: 'RON', date: '2026-03-14' }, { fetchFn, config });

    expect(String(fetchFn.mock.calls[0][0])).toBe(
      'http://rates.test/v2/rate/EUR/RON?date=2026-03-14',
    );
  });

  it('fără dată nu trimite parametrul date', async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({ rate: 4.97 }));

    await run(fetchFn);

    expect(String(fetchFn.mock.calls[0][0])).toBe('http://rates.test/v2/rate/EUR/RON');
  });

  it('întoarce cursul și data raportată', async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({ rate: 4.97, date: '2026-03-13' }));

    await expect(run(fetchFn)).resolves.toEqual({ rate: 4.97, date: '2026-03-13' });
  });

  it('acceptă și forma veche, cu rates: { RON: ... }', async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({ date: '2026-03-13', rates: { RON: 4.9 } }));

    await expect(run(fetchFn)).resolves.toEqual({ rate: 4.9, date: '2026-03-13' });
  });

  it('data lipsă sau ciudată din răspuns devine null', async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({ rate: 4.9, date: 'mâine' }));

    await expect(run(fetchFn)).resolves.toEqual({ rate: 4.9, date: null });
  });

  it('reîncearcă după 500 și reușește', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json({}, 500))
      .mockResolvedValueOnce(json({}, 503))
      .mockResolvedValueOnce(json({ rate: 4.97 }));

    await expect(run(fetchFn)).resolves.toMatchObject({ rate: 4.97 });
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('reîncearcă după 429', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json({}, 429))
      .mockResolvedValueOnce(json({ rate: 1.08 }));

    await expect(run(fetchFn)).resolves.toMatchObject({ rate: 1.08 });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('reîncearcă după o eroare de rețea', async () => {
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(json({ rate: 4.97 }));

    await expect(run(fetchFn)).resolves.toMatchObject({ rate: 4.97 });
  });

  it('se oprește după numărul limitat de încercări (1 + retries) și dă 502', async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({}, 500));

    await expect(run(fetchFn)).rejects.toMatchObject(unavailable);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('cu retries=0 face o singură încercare', async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({}, 500));

    await expect(run(fetchFn, { retries: 0 })).rejects.toMatchObject(unavailable);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('nu reîncearcă după o eroare 4xx (cererea e greșită)', async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({ message: 'invalid currency' }, 422));

    await expect(run(fetchFn)).rejects.toMatchObject(unavailable);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('dă timeout când serviciul nu răspunde la timp, și transmite semnalul de anulare', async () => {
    const fetchFn = vi.fn((url, { signal }) => {
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    });

    const error = await run(fetchFn, { timeoutMs: 50, retries: 1 }).catch((e) => e);

    expect(error).toMatchObject(unavailable);
    expect(error.details).toEqual([{ message: 'Timeout' }]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['fără curs', { date: '2026-03-14' }],
    ['curs text', { rate: '4.97' }],
    ['curs zero', { rate: 0 }],
    ['curs negativ', { rate: -1 }],
    ['corp null', null],
  ])('răspuns 200 cu corp neașteptat (%s) dă 502 și nu se reîncearcă', async (name, body) => {
    const fetchFn = vi.fn().mockResolvedValue(json(body));

    await expect(run(fetchFn)).rejects.toMatchObject(unavailable);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('răspuns 200 care nu e JSON este reîncercat', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response('<html>', { status: 200 }))
      .mockResolvedValueOnce(json({ rate: 4.97 }));

    await expect(run(fetchFn)).resolves.toMatchObject({ rate: 4.97 });
  });

  it('mesajul de eroare nu dezvăluie adresa sau corpul răspunsului', async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({ message: 'secret intern' }, 500));

    const error = await run(fetchFn).catch((e) => e);

    expect(JSON.stringify([error.message, error.details])).not.toMatch(/secret|rates\.test/);
  });
});
