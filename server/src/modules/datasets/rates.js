import { AppError } from '../../utils/AppError.js';
import * as ratesService from '../integrations/ratesService.js';

// Legătura exportului cu serviciul de cursuri al modulului integrations (Alexandru).
// Un modul folosește alt modul doar prin serviciul lui (docs/architecture.md).
export async function loadRatesService() {
  return ratesService;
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
