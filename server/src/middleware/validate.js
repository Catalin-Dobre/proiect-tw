import { AppError } from '../utils/AppError.js';

// Validează req.body sau req.params cu o schemă zod și înlocuiește valorile cu cele curățate
// (de exemplu emailul fără spații și cu litere mici). Erorile devin 400 în formatul comun.
export function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.length ? issue.path.join('.') : source,
        message: issue.message,
      }));
      return next(new AppError('VALIDATION_ERROR', 'Date invalide', details));
    }
    if (source === 'params') req.validatedParams = result.data;
    else req[source] = result.data;
    return next();
  };
}
