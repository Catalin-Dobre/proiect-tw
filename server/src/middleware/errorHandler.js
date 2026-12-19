import { AppError } from '../utils/AppError.js';

// Pentru rutele care nu există. Se înregistrează după toate rutele.
export function notFound(req, res, next) {
  next(new AppError('NOT_FOUND', 'Resursa nu există'));
}

// Transformă erorile cunoscute din Express (de ex. JSON invalid în corpul cererii) în AppError.
function fromExpressError(err) {
  if (err.type === 'entity.parse.failed') {
    return new AppError('VALIDATION_ERROR', 'Corpul cererii nu este JSON valid');
  }
  if (err.type === 'entity.too.large') {
    return new AppError('VALIDATION_ERROR', 'Corpul cererii este prea mare');
  }
  return null;
}

// Singurul loc care scrie răspunsurile de eroare, în formatul comun:
// { "error": { "code", "message", "details"? } }
// eslint-disable-next-line no-unused-vars -- Express recunoaște middleware-ul de erori după cei 4 parametri.
export function errorHandler(err, req, res, next) {
  const appError = err instanceof AppError ? err : fromExpressError(err);

  if (!appError) {
    // Eroare neașteptată: detaliile rămân doar în logul serverului, nu în răspuns.
    if (process.env.NODE_ENV !== 'test') {
      console.error(`[${req.method} ${req.originalUrl}]`, err);
    }
    return res
      .status(500)
      .json({ error: { code: 'INTERNAL_ERROR', message: 'Eroare internă a serverului' } });
  }

  const body = { code: appError.code, message: appError.message };
  if (appError.details?.length) body.details = appError.details;
  return res.status(appError.status).json({ error: body });
}
