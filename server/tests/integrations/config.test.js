import { describe, expect, it } from 'vitest';
import { readRatesConfig } from '../../src/modules/integrations/ratesConfig.js';

describe('readRatesConfig', () => {
  it('folosește valorile implicite când nu e setat nimic', () => {
    expect(readRatesConfig({})).toEqual({
      baseUrl: 'https://api.frankfurter.dev',
      timeoutMs: 3000,
      retries: 2,
      retryDelayMs: 200,
    });
  });

  it('citește valorile din mediu și păstrează doar originea adresei', () => {
    const config = readRatesConfig({
      RATES_API_URL: 'http://localhost:4010/ceva/in-plus',
      RATES_TIMEOUT_MS: '500',
      RATES_RETRIES: '0',
      RATES_RETRY_DELAY_MS: '0',
    });

    expect(config).toEqual({
      baseUrl: 'http://localhost:4010',
      timeoutMs: 500,
      retries: 0,
      retryDelayMs: 0,
    });
  });

  it.each([
    ['RATES_API_URL', 'nu-e-adresa'],
    ['RATES_API_URL', 'ftp://exemplu.ro'],
    ['RATES_TIMEOUT_MS', '10'],
    ['RATES_TIMEOUT_MS', 'abc'],
    ['RATES_TIMEOUT_MS', '1.5'],
    ['RATES_RETRIES', '-1'],
    ['RATES_RETRIES', '6'],
    ['RATES_RETRY_DELAY_MS', '99999'],
  ])('%s=%s este refuzat cu o eroare clară', (name, value) => {
    expect(() => readRatesConfig({ [name]: value })).toThrow(name);
  });

  it('un șir gol înseamnă „nesetat”', () => {
    expect(readRatesConfig({ RATES_TIMEOUT_MS: '' }).timeoutMs).toBe(3000);
  });
});
