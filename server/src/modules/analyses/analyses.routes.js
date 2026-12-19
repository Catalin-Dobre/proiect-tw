import { Router } from 'express';
import { AppError } from '../../utils/AppError.js';
import {
  createAnalysis,
  deleteAnalysis,
  getAnalysis,
  getHistory,
  listAnalyses,
  transitionAnalysis,
  updateAnalysis,
} from './analysisService.js';

// Rutele sunt subțiri: iau utilizatorul autentificat și corpul cererii, apoi cheamă serviciul.
// Autentificarea (middleware-ul lui Catalin) trebuie montată ÎNAINTE de acest router și să seteze
// req.user = { id, role }. Dacă lipsește, răspundem 401, nu 500.
function actorOf(req) {
  const user = req.user;
  if (!user || !Number.isInteger(user.id) || !['analyst', 'admin'].includes(user.role)) {
    throw new AppError('UNAUTHENTICATED', 'Trebuie să fii autentificat');
  }
  return { id: user.id, role: user.role };
}

// Împachetează un handler async ca erorile lui să ajungă la errorHandler (Express 5 o face oricum,
// dar așa actorOf rămâne în același try și codul e explicit).
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(actorOf(req), req, res);
  } catch (error) {
    next(error);
  }
};

export const analysesRouter = Router();

analysesRouter.get(
  '/',
  handle(async (actor, req, res) => {
    res.json({ data: await listAnalyses(actor) });
  }),
);

analysesRouter.post(
  '/',
  handle(async (actor, req, res) => {
    res.status(201).json({ data: await createAnalysis(actor, req.body) });
  }),
);

analysesRouter.get(
  '/:id',
  handle(async (actor, req, res) => {
    res.json({ data: await getAnalysis(actor, req.params.id) });
  }),
);

analysesRouter.patch(
  '/:id',
  handle(async (actor, req, res) => {
    res.json({ data: await updateAnalysis(actor, req.params.id, req.body) });
  }),
);

analysesRouter.delete(
  '/:id',
  handle(async (actor, req, res) => {
    await deleteAnalysis(actor, req.params.id);
    res.status(204).end();
  }),
);

analysesRouter.post(
  '/:id/transitions',
  handle(async (actor, req, res) => {
    res.json({ data: await transitionAnalysis(actor, req.params.id, req.body) });
  }),
);

analysesRouter.get(
  '/:id/history',
  handle(async (actor, req, res) => {
    res.json({ data: await getHistory(actor, req.params.id) });
  }),
);
