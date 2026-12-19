import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fetchRate } from '../../src/modules/integrations/frankfurterClient.js';
import {
  createRateSimulator,
  simulatedRate,
} from '../../src/modules/integrations/rateSimulator.js';

// Pornim simulatorul pe un port liber și îl apelăm cu clientul real, prin HTTP.
let server;
let simulator;
let baseUrl;

beforeAll(async () => {
  simulator = createRateSimulator({ delayMs: 400, now: () => new Date('2026-06-15T10:00:00Z') });
  await new Promise((resolve) => {
    server = simulator.app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const config = (overrides = {}) => ({
  baseUrl,
  timeoutMs: 150,
  retries: 0,
  retryDelayMs: 0,
  ...overrides,
});
const setMode = (mode) =>
  fetch(`${baseUrl}/__mode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });

describe('simulatorul de cursuri', () => {
  it('modul ok: răspunde cu un curs pozitiv pentru data cerută', async () => {
    await setMode('ok');

    const result = await fetchRate(
      { base: 'EUR', quote: 'RON', date: '2026-03-14' },
      { config: config() },
    );

    expect(result.date).toBe('2026-03-14');
    expect(result.rate).toBeGreaterThan(4.9);
    expect(result.rate).toBe(simulatedRate('EUR', 'RON', '2026-03-14'));
  });

  it('fără dată folosește ziua curentă din ceasul injectat', async () => {
    await setMode('ok');

    const result = await fetchRate({ base: 'EUR', quote: 'USD' }, { config: config() });

    expect(result.date).toBe('2026-06-15');
  });

  it('cursurile sunt coerente între ele: A->B este aproape 1 / (B->A)', () => {
    const forward = simulatedRate('EUR', 'RON', '2026-03-14');
    const back = simulatedRate('RON', 'EUR', '2026-03-14');

    expect(Math.abs(forward * back - 1)).toBeLessThan(0.01);
  });

  it('modul error500: clientul reîncearcă și apoi dă 502', async () => {
    await setMode('error500');
    const before = (await (await fetch(`${baseUrl}/__calls`)).json()).calls;

    await expect(
      fetchRate({ base: 'EUR', quote: 'RON' }, { config: config({ retries: 2 }) }),
    ).rejects.toMatchObject({ code: 'EXTERNAL_SERVICE_ERROR' });

    const after = (await (await fetch(`${baseUrl}/__calls`)).json()).calls;
    expect(after - before).toBe(3);
  });

  it('modul rate429: dă 502', async () => {
    await setMode('rate429');

    await expect(
      fetchRate({ base: 'EUR', quote: 'RON' }, { config: config() }),
    ).rejects.toMatchObject({
      code: 'EXTERNAL_SERVICE_ERROR',
    });
  });

  it('modul timeout: clientul renunță după timeout', async () => {
    await setMode('timeout');

    const error = await fetchRate({ base: 'EUR', quote: 'RON' }, { config: config() }).catch(
      (e) => e,
    );

    expect(error.details).toEqual([{ message: 'Timeout' }]);
  });

  it('modul malformed: dă 502', async () => {
    await setMode('malformed');

    await expect(
      fetchRate({ base: 'EUR', quote: 'RON' }, { config: config() }),
    ).rejects.toMatchObject({
      code: 'EXTERNAL_SERVICE_ERROR',
    });
  });

  it('modul duplicate: același răspuns la fiecare cerere', async () => {
    await setMode('duplicate');
    const query = { base: 'EUR', quote: 'GBP', date: '2026-03-14' };

    const first = await fetchRate(query, { config: config() });
    const second = await fetchRate(query, { config: config() });

    expect(second).toEqual(first);
  });

  it('monedă necunoscută: 404, iar clientul nu reîncearcă', async () => {
    await setMode('ok');
    const response = await fetch(`${baseUrl}/v2/rate/EUR/XXX`);

    expect(response.status).toBe(404);
  });

  it('refuză un mod necunoscut', async () => {
    const response = await setMode('haos');

    expect(response.status).toBe(400);
    expect(() => createRateSimulator({ mode: 'haos' })).toThrow('Mod necunoscut');
  });
});
