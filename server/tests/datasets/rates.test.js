import { describe, expect, it, vi } from 'vitest';
import { getConversion, loadRatesService } from '../../src/modules/datasets/rates.js';
import { AppError } from '../../src/utils/AppError.js';

// Legătura cu serviciul de cursuri din modulul integrations. Serviciul e simulat printr-un
// încărcător fals, ca testul să verifice doar ce face exportul cu răspunsul lui.
const fakeService = (getRate) => async () => ({
  getRate,
  convertCents: (cents, rate) => Math.round(cents * rate),
});

describe('getConversion', () => {
  it('cere cel mai recent curs și convertește cu acel curs', async () => {
    const getRate = vi.fn().mockResolvedValue({ date: '2026-12-18', rate: 4.9765 });

    const conversion = await getConversion('EUR', 'RON', fakeService(getRate));

    expect(getRate).toHaveBeenCalledWith({ base: 'EUR', quote: 'RON' });
    expect(conversion).toMatchObject({ currency: 'RON', rate: 4.9765, date: '2026-12-18' });
    expect(conversion.convert(2000)).toBe(9953);
  });

  it('transmite mai departe eroarea serviciului (502)', async () => {
    const getRate = vi
      .fn()
      .mockRejectedValue(new AppError('EXTERNAL_SERVICE_ERROR', 'Serviciul nu răspunde'));
    await expect(getConversion('EUR', 'RON', fakeService(getRate))).rejects.toMatchObject({
      code: 'EXTERNAL_SERVICE_ERROR',
      message: 'Serviciul nu răspunde',
    });
  });

  it('fără modulul de cursuri -> 502', async () => {
    await expect(getConversion('EUR', 'RON', async () => null)).rejects.toMatchObject({
      code: 'EXTERNAL_SERVICE_ERROR',
      status: 502,
    });
  });
});

describe('loadRatesService', () => {
  // Înainte de integrarea modulului lui Alexandru întoarce null; după, modulul cu getRate.
  it('întoarce serviciul de cursuri sau null dacă modulul nu există încă', async () => {
    const service = await loadRatesService();
    if (service !== null) {
      expect(typeof service.getRate).toBe('function');
      expect(typeof service.convertCents).toBe('function');
    }
  });
});
