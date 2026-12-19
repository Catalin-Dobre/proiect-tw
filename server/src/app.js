import express from 'express';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { healthRouter } from './modules/health/health.routes.js';

// Creează aplicația fără să pornească serverul, ca testele să o poată folosi direct (Supertest).
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  // Rutele modulelor. Fiecare modul nou adaugă aici un singur rând.
  app.use('/api/health', healthRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
