import { Router } from 'express';
import { AppError } from '../../utils/AppError.js';
import { getRate } from './ratesService.js';

const ALLOWED_PARAMS = ['base', 'quote', 'date'];

// GET /api/rates?base=EUR&quote=RON[&date=YYYY-MM-DD]
// Cere utilizator autentificat (req.user pus de middleware-ul lui Catalin, montat înaintea routerului).
export function createRatesRouter(deps = {}) {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      if (!req.user) throw new AppError('UNAUTHENTICATED', 'Trebuie să fii autentificat');

      const unknown = Object.keys(req.query).filter((name) => !ALLOWED_PARAMS.includes(name));
      if (unknown.length) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Parametri necunoscuți',
          unknown.map((name) => ({ field: name, message: 'Parametru necunoscut' })),
        );
      }

      const { base, quote, date } = req.query;
      res.json({ data: await getRate({ base, quote, date }, deps) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
