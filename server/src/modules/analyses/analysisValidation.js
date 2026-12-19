import { AppError } from '../../utils/AppError.js';

// Validarea intrărilor pentru analize. Valorile permise sunt cele din docs/architecture.md:
// aceleași nume ca la endpointul de agregare (GET /api/datasets/:id/aggregate) și ca la filtrele
// comune. Parametrii necunoscuți sau invalizi produc 400; nu sunt ignorați.

export const GROUP_BY = Object.freeze(['none', 'month', 'region', 'category', 'channel']);
export const METRICS = Object.freeze(['revenue', 'avgRevenue', 'quantity', 'count']);
// Contractul nu definește tipurile de grafic; lista e propunerea noastră, de confirmat în echipă.
export const CHART_TYPES = Object.freeze(['bar', 'line', 'pie']);
export const CHANNELS = Object.freeze(['online', 'store']);

const CONFIG_KEYS = ['filters', 'groupBy', 'metric', 'chartType'];
const FILTER_KEYS = ['dateFrom', 'dateTo', 'region', 'category', 'product', 'channel'];
const TEXT_FILTERS = ['region', 'category', 'product'];

export const NAME_MAX_LENGTH = 100;
export const FILTER_TEXT_MAX_LENGTH = 100;

const isPlainObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Data calendaristică reală în formatul YYYY-MM-DD (2026-02-30 nu trece).
function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function checkOneOf(errors, field, value, allowed) {
  if (!allowed.includes(value)) {
    errors.push({ field, message: `Valori permise: ${allowed.join(', ')}` });
    return false;
  }
  return true;
}

function validateFilters(filters, errors) {
  if (!isPlainObject(filters)) {
    errors.push({ field: 'config.filters', message: 'Trebuie să fie un obiect' });
    return {};
  }

  for (const key of Object.keys(filters)) {
    if (!FILTER_KEYS.includes(key)) {
      errors.push({
        field: `config.filters.${key}`,
        message: `Filtru necunoscut. Filtre permise: ${FILTER_KEYS.join(', ')}`,
      });
    }
  }

  const clean = {};

  for (const key of ['dateFrom', 'dateTo']) {
    if (filters[key] === undefined) continue;
    if (isValidDate(filters[key])) {
      clean[key] = filters[key];
    } else {
      errors.push({
        field: `config.filters.${key}`,
        message: 'Trebuie să fie o dată validă, în formatul YYYY-MM-DD',
      });
    }
  }
  if (clean.dateFrom && clean.dateTo && clean.dateFrom > clean.dateTo) {
    errors.push({
      field: 'config.filters.dateFrom',
      message: 'dateFrom nu poate fi după dateTo',
    });
  }

  for (const key of TEXT_FILTERS) {
    if (filters[key] === undefined) continue;
    const value = filters[key];
    if (typeof value === 'string' && value.length > 0 && value.length <= FILTER_TEXT_MAX_LENGTH) {
      clean[key] = value;
    } else {
      errors.push({
        field: `config.filters.${key}`,
        message: `Trebuie să fie un text de 1-${FILTER_TEXT_MAX_LENGTH} caractere`,
      });
    }
  }

  if (filters.channel !== undefined) {
    if (checkOneOf(errors, 'config.filters.channel', filters.channel, CHANNELS)) {
      clean.channel = filters.channel;
    }
  }

  return clean;
}

/**
 * Validează configurația unei analize și o întoarce curățată (doar câmpurile cunoscute).
 * Adună toate erorile într-un singur răspuns 400, cu câte un element în details pentru fiecare.
 *
 * @param {unknown} config corpul câmpului `config`
 * @returns {{ filters: object, groupBy: string, metric: string, chartType: string }}
 */
export function validateConfig(config) {
  const errors = [];

  if (!isPlainObject(config)) {
    throw new AppError('VALIDATION_ERROR', 'Configurație invalidă', [
      { field: 'config', message: 'Trebuie să fie un obiect' },
    ]);
  }

  for (const key of Object.keys(config)) {
    if (!CONFIG_KEYS.includes(key)) {
      errors.push({
        field: `config.${key}`,
        message: `Câmp necunoscut. Câmpuri permise: ${CONFIG_KEYS.join(', ')}`,
      });
    }
  }

  const filters = config.filters === undefined ? {} : validateFilters(config.filters, errors);

  const required = { groupBy: GROUP_BY, metric: METRICS, chartType: CHART_TYPES };
  const clean = { filters };
  for (const [key, allowed] of Object.entries(required)) {
    if (config[key] === undefined) {
      errors.push({ field: `config.${key}`, message: 'Câmp obligatoriu' });
    } else if (checkOneOf(errors, `config.${key}`, config[key], allowed)) {
      clean[key] = config[key];
    }
  }

  if (errors.length > 0) {
    throw new AppError('VALIDATION_ERROR', 'Configurație invalidă', errors);
  }
  return clean;
}

/**
 * Validează numele unei analize și îl întoarce fără spații la capete.
 * @param {unknown} name
 * @returns {string}
 */
export function validateName(name) {
  const clean = typeof name === 'string' ? name.trim() : '';
  if (clean.length === 0 || clean.length > NAME_MAX_LENGTH) {
    throw new AppError('VALIDATION_ERROR', 'Nume invalid', [
      { field: 'name', message: `Trebuie să fie un text de 1-${NAME_MAX_LENGTH} caractere` },
    ]);
  }
  return clean;
}
