import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { serveClient } from './middleware/serveClient.js';
import { analysesRouter } from './modules/analyses/analyses.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { datasetsRouter } from './modules/datasets/datasets.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { createRatesRouter } from './modules/integrations/rates.routes.js';
import { usersRouter } from './modules/users/users.routes.js';

// Creează aplicația fără să pornească serverul, ca testele să o poată folosi direct (Supertest).
// `clientDist`: folderul interfeței construite. Implicit e servit doar în producție; testele
// pot da un folder propriu. Fără el, serverul răspunde doar la /api (ca în dezvoltare, unde
// interfața o servește Vite).
export function createApp({ clientDist = env.isProduction ? env.clientDist : null } = {}) {
  const app = express();

  app.disable('x-powered-by');
  // Antete de securitate HTTP (docs/security.md).
  app.use(helmet());
  // CORS doar pentru frontendul nostru, cu cookie (docs/security.md).
  app.use(cors({ origin: env.clientOrigin, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));

  // Rutele modulelor. Fiecare modul nou adaugă aici un singur rând.
  app.use('/api/health', healthRouter);
  app.use('/api/auth', createAuthRouter());
  app.use('/api/users', usersRouter);
  app.use('/api/datasets', datasetsRouter);
  app.use('/api/analyses', requireAuth, analysesRouter);
  app.use('/api/rates', requireAuth, createRatesRouter());

  // Interfața React (doar dacă e construită și cerută). /api rămâne mereu JSON, inclusiv 404.
  if (clientDist) app.use(serveClient(clientDist));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
