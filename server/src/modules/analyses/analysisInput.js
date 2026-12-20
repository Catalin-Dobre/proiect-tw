import { AppError } from '../../utils/AppError.js';
import { validateConfig, validateName } from './analysisValidation.js';

// Validarea corpurilor de cerere și a parametrilor din URL pentru rutele analizelor.
// Câmpurile necunoscute sunt respinse (400), nu ignorate, iar toate erorile se întorc deodată.

const isPlainObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function invalid(field, message) {
  return new AppError('VALIDATION_ERROR', 'Date invalide', [{ field, message }]);
}

// Număr întreg pozitiv, ca număr JSON (nu ca text): pentru câmpurile din corpul cererii.
export function parsePositiveInteger(value, field) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw invalid(field, 'Trebuie să fie un număr întreg pozitiv');
  }
  return value;
}

// Id din URL (ex. /api/analyses/12): vine ca text, deci acceptăm doar cifre, fără zerouri la început.
export function parseIdParam(value) {
  const parsed = typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value) ? Number(value) : value;
  return parsePositiveInteger(parsed, 'id');
}

// Verifică un corp de cerere: trebuie să fie obiect, fără câmpuri în plus, iar fiecare câmp trece
// prin verificatorul lui. Erorile tuturor câmpurilor se adună într-un singur răspuns 400.
function parseBody(body, checks) {
  if (!isPlainObject(body)) {
    throw invalid('body', 'Corpul cererii trebuie să fie un obiect JSON');
  }

  const allowed = Object.keys(checks);
  const details = Object.keys(body)
    .filter((key) => !allowed.includes(key))
    .map((key) => ({
      field: key,
      message: `Câmp necunoscut. Câmpuri permise: ${allowed.join(', ')}`,
    }));

  const values = {};
  for (const [key, check] of Object.entries(checks)) {
    try {
      values[key] = check(body[key]);
    } catch (err) {
      if (err instanceof AppError && err.code === 'VALIDATION_ERROR') {
        details.push(...(err.details ?? []));
      } else {
        throw err;
      }
    }
  }

  if (details.length > 0) throw new AppError('VALIDATION_ERROR', 'Date invalide', details);
  return values;
}

const optional = (check) => (value) => (value === undefined ? undefined : check(value));

/** POST /api/analyses: { name, datasetId, config } */
export function validateCreateBody(body) {
  return parseBody(body, {
    name: validateName,
    datasetId: (value) => parsePositiveInteger(value, 'datasetId'),
    config: validateConfig,
  });
}

/** PATCH /api/analyses/:id: { version, name?, config? }, cu cel puțin unul dintre name și config */
export function validateUpdateBody(body) {
  const values = parseBody(body, {
    version: (value) => parsePositiveInteger(value, 'version'),
    name: optional(validateName),
    config: optional(validateConfig),
  });

  if (values.name === undefined && values.config === undefined) {
    throw invalid('body', 'Trimite cel puțin unul dintre câmpurile name și config');
  }
  return values;
}

/** POST /api/analyses/:id/transitions: { action, version, comment? } */
export function validateTransitionBody(body) {
  return parseBody(body, {
    // Acțiunea și comentariul sunt verificate de mașina de stări (applyTransition).
    action: (value) => value,
    version: (value) => parsePositiveInteger(value, 'version'),
    comment: (value) => value,
  });
}
