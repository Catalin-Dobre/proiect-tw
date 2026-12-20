import { z } from 'zod';
import { AppError } from '../../utils/AppError.js';

// Filtrele comune pentru records, aggregate și export.csv (docs/architecture.md, „Filtre comune”).
// Un singur constructor de WHERE pentru toate trei, ca exportul să conțină exact rândurile
// pe care utilizatorul le vede la listare.

export const CHANNELS = Object.freeze(['online', 'store']);

// Coloanele după care se poate sorta. Numele coloanei vine din această listă, nu din cerere.
export const SORT_COLUMNS = Object.freeze(['date', 'quantity', 'unitPriceCents']);

const isRealDate = (value) => {
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
};

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data trebuie să fie în formatul YYYY-MM-DD')
  .refine(isRealDate, 'Data nu există');

const text = z
  .string()
  .trim()
  .min(1, 'Valoarea nu poate fi goală')
  .max(100, 'Maximum 100 de caractere');

export const filterShape = {
  dateFrom: day.optional(),
  dateTo: day.optional(),
  region: text.optional(),
  category: text.optional(),
  product: text.optional(),
  channel: z
    .enum(CHANNELS, { error: `Canalul trebuie să fie unul dintre: ${CHANNELS.join(', ')}` })
    .optional(),
};

export const sortParam = z
  .enum([...SORT_COLUMNS, ...SORT_COLUMNS.map((column) => `-${column}`)], {
    error: `Sortarea trebuie să fie una dintre: ${SORT_COLUMNS.join(', ')} (cu - pentru descrescător)`,
  })
  .default('-date');

// dateFrom ≤ dateTo. Se aplică pe schema finală, după ce i s-au adăugat parametrii proprii.
export function withDateRange(schema) {
  return schema.refine((q) => !q.dateFrom || !q.dateTo || q.dateFrom <= q.dateTo, {
    message: 'dateFrom trebuie să fie cel mult egal cu dateTo',
    path: ['dateFrom'],
  });
}

// În Express 5, req.query nu se poate înlocui, deci middleware-ul validate nu se poate folosi
// pentru query string. Aceeași transformare a erorilor, în formatul comun.
export function parseQuery(schema, query) {
  const result = schema.safeParse(query);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.length ? issue.path.join('.') : 'query',
      message: issue.message,
    }));
    throw new AppError('VALIDATION_ERROR', 'Parametri invalizi', details);
  }
  return result.data;
}

export function pickFilters(query) {
  const filters = {};
  for (const key of Object.keys(filterShape)) {
    if (query[key] !== undefined) filters[key] = query[key];
  }
  return filters;
}

// Construiește condițiile WHERE cu valori parametrizate (?), niciodată concatenate în SQL.
export function buildWhere(datasetId, filters) {
  const clauses = ['datasetId = ?'];
  const values = [datasetId];
  if (filters.dateFrom) {
    clauses.push('date >= ?');
    values.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    clauses.push('date <= ?');
    values.push(filters.dateTo);
  }
  for (const column of ['region', 'category', 'product', 'channel']) {
    if (filters[column] !== undefined) {
      clauses.push(`${column} = ?`);
      values.push(filters[column]);
    }
  }
  return { clauses, values };
}

export function parseSort(sort) {
  const descending = sort.startsWith('-');
  return { column: descending ? sort.slice(1) : sort, descending };
}
