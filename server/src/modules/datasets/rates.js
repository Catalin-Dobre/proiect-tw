import { AppError } from '../../utils/AppError.js';

// Legătura exportului cu serviciul de cursuri al modulului integrations (Alexandru).
// Un modul folosește alt modul doar prin serviciul lui (docs/architecture.md).
//
// Serviciul nu e încă în main, deci se încarcă la nevoie: până apare, un export în altă monedă
// răspunde 502. După ce intră în main, importul dinamic se poate înlocui cu unul static:
//   import { convertCents, getRate } from '../integrations/ratesService.js';
export async function loadRatesService() {
  try {
    return await import('../integrations/ratesService.js');
  } catch (error) {
    if (error?.code === 'ERR_MODULE_NOT_FOUND' && String(error.message).includes('ratesService')) {
      return null;
    }
    throw error;
  }
}

/**
 * Cel mai recent curs de la `base` la `quote` și funcția de conversie cu acel curs.
 * Tot fișierul folosește un singur curs. 502 dacă nu există curs (nici în cache).
 * `load` se poate înlocui în teste.
 */
export async function getConversion(base, quote, load = loadRatesService) {
  const service = await load();
  if (!service) {
    throw new AppError(
      'EXTERNAL_SERVICE_ERROR',
      'Serviciul de cursuri valutare nu este disponibil',
    );
  }
  const { rate, date } = await service.getRate({ base, quote });
  return {
    currency: quote,
    rate,
    date,
    convert: (cents) => service.convertCents(cents, rate),
  };
}
