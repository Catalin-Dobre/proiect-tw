import { Router } from 'express';
import { sequelize } from '../../config/database.js';
import { AppError } from '../../utils/AppError.js';

export const healthRouter = Router();

// GET /api/health: arată că serverul rulează și că baza de date răspunde.
healthRouter.get('/', async (req, res) => {
  try {
    await sequelize.query('SELECT 1');
  } catch {
    throw new AppError('INTERNAL_ERROR', 'Baza de date nu răspunde');
  }
  res.json({ data: { status: 'ok', database: 'ok' } });
});
