import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { AppError } from '../../utils/AppError.js';
import { loginSchema, registerSchema } from './auth.schemas.js';
import { login, register } from './auth.service.js';
import { clearSessionCookie, setSessionCookie } from './session.js';
import { signSession } from './token.js';

export const LOGIN_RATE_LIMIT = Object.freeze({ windowMs: 15 * 60 * 1000, limit: 10 });

// Routerul se creează pentru fiecare aplicație, ca limitatorul de login să nu fie comun
// între aplicațiile create în teste.
export function createAuthRouter() {
  const router = Router();

  // Cel mult 10 încercări eșuate de login la 15 minute de la aceeași adresă IP (F5.5).
  // Încercările reușite nu se numără.
  const loginLimiter = rateLimit({
    ...LOGIN_RATE_LIMIT,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(
        new AppError(
          'RATE_LIMITED',
          'Prea multe încercări de autentificare. Reîncearcă mai târziu.',
        ),
      ),
  });

  router.post('/register', validate(registerSchema), async (req, res) => {
    const user = await register(req.body);
    res.status(201).json({ data: user });
  });

  router.post('/login', loginLimiter, validate(loginSchema), async (req, res) => {
    const user = await login(req.body);
    setSessionCookie(res, signSession(user.id));
    res.json({ data: user });
  });

  // Publică și idempotentă: șterge cookie-ul chiar dacă sesiunea a expirat deja.
  router.post('/logout', (req, res) => {
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ data: req.user });
  });

  return router;
}
