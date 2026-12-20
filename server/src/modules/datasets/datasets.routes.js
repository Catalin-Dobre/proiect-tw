import { once } from 'node:events';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { headerLine, rowLine } from './csv.js';
import { CURRENCIES } from './dataset.model.js';
import {
  filterShape,
  parseQuery,
  pickFilters,
  sortParam,
  withDateRange,
} from './datasetFilters.js';
import {
  GROUP_BY,
  METRICS,
  aggregate,
  createDataset,
  deleteDataset,
  getDataset,
  iterateRecords,
  listDatasets,
  listRecords,
  updateDataset,
} from './datasets.service.js';
import { getConversion } from './rates.js';

// ---------------------------------------------------------------------------------------------
// Scheme de validare. strictObject: parametrii necunoscuți dau 400, nu sunt ignorați.

const idParams = z.strictObject({
  id: z.coerce
    .number({ error: 'Id invalid' })
    .int('Id invalid')
    .positive('Id invalid')
    .max(Number.MAX_SAFE_INTEGER, 'Id invalid'),
});

const currency = z.enum(CURRENCIES, {
  error: `Moneda trebuie să fie una dintre: ${CURRENCIES.join(', ')}`,
});

const datasetFields = {
  name: z.string().trim().min(1, 'Numele este obligatoriu').max(200, 'Maximum 200 de caractere'),
  description: z.string().trim().max(2000, 'Maximum 2000 de caractere').nullable(),
  source: z.string().trim().max(200, 'Maximum 200 de caractere').nullable(),
  currency,
};

const createBody = z.strictObject({
  ...datasetFields,
  description: datasetFields.description.optional(),
  source: datasetFields.source.optional(),
});

const updateBody = z
  .strictObject({
    name: datasetFields.name.optional(),
    description: datasetFields.description.optional(),
    source: datasetFields.source.optional(),
    currency: currency.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Trimiteți cel puțin un câmp de modificat');

const recordsQuery = withDateRange(
  z.strictObject({
    ...filterShape,
    sort: sortParam,
    limit: z.coerce
      .number({ error: 'limit trebuie să fie un număr' })
      .int('limit trebuie să fie întreg')
      .min(1, 'Minimum 1')
      .max(100, 'Maximum 100')
      .default(50),
    cursor: z.string().max(1_000, 'Cursor invalid').optional(),
  }),
);

const aggregateQuery = withDateRange(
  z.strictObject({
    ...filterShape,
    groupBy: z.enum(Object.keys(GROUP_BY), {
      error: `groupBy trebuie să fie unul dintre: ${Object.keys(GROUP_BY).join(', ')}`,
    }),
    metric: z.enum(Object.keys(METRICS), {
      error: `metric trebuie să fie una dintre: ${Object.keys(METRICS).join(', ')}`,
    }),
  }),
);

const exportQuery = withDateRange(
  z.strictObject({ ...filterShape, sort: sortParam, currency: currency.optional() }),
);

// ---------------------------------------------------------------------------------------------

export const datasetsRouter = Router();

// Orice rută de seturi de date cere autentificare; scrierea cere în plus rolul admin.
datasetsRouter.use(requireAuth);
const adminOnly = requireRole('admin');

datasetsRouter.get('/', async (req, res) => {
  res.json({ data: await listDatasets() });
});

datasetsRouter.post('/', adminOnly, validate(createBody), async (req, res) => {
  res.status(201).json({ data: await createDataset(req.user, req.body) });
});

datasetsRouter.get('/:id', validate(idParams, 'params'), async (req, res) => {
  res.json({ data: await getDataset(req.validatedParams.id) });
});

datasetsRouter.patch(
  '/:id',
  adminOnly,
  validate(idParams, 'params'),
  validate(updateBody),
  async (req, res) => {
    res.json({ data: await updateDataset(req.validatedParams.id, req.body) });
  },
);

datasetsRouter.delete('/:id', adminOnly, validate(idParams, 'params'), async (req, res) => {
  await deleteDataset(req.validatedParams.id);
  res.status(204).end();
});

datasetsRouter.get('/:id/records', validate(idParams, 'params'), async (req, res) => {
  const query = parseQuery(recordsQuery, req.query);
  const result = await listRecords(req.validatedParams.id, {
    filters: pickFilters(query),
    sort: query.sort,
    limit: query.limit,
    cursor: query.cursor,
  });
  res.json(result);
});

datasetsRouter.get('/:id/aggregate', validate(idParams, 'params'), async (req, res) => {
  const query = parseQuery(aggregateQuery, req.query);
  const data = await aggregate(req.validatedParams.id, {
    filters: pickFilters(query),
    groupBy: query.groupBy,
    metric: query.metric,
  });
  res.json({ data });
});

datasetsRouter.get('/:id/export.csv', validate(idParams, 'params'), async (req, res) => {
  const query = parseQuery(exportQuery, req.query);
  const dataset = await getDataset(req.validatedParams.id);

  // Cursul se obține înainte de primul byte trimis: dacă serviciul cade, clientul primește
  // o eroare clară (502), nu un fișier incomplet.
  const conversion =
    query.currency && query.currency !== dataset.currency
      ? await getConversion(dataset.currency, query.currency)
      : null;

  res.status(200);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="dataset-${dataset.id}.csv"`);

  // Clientul a închis conexiunea: nu mai citim din baza de date.
  let closed = false;
  res.on('close', () => {
    closed = true;
  });

  // După primul byte nu mai putem trimite o eroare JSON; la o eroare, închidem conexiunea,
  // ca clientul să vadă că fișierul e incomplet.
  try {
    res.write(headerLine(Boolean(conversion)));
    const batches = iterateRecords(dataset.id, { filters: pickFilters(query), sort: query.sort });
    for await (const rows of batches) {
      if (closed) break;
      const chunk = rows.map((row) => rowLine(row, dataset.currency, conversion)).join('');
      // Backpressure: dacă bufferul e plin, așteptăm să se golească înainte de lotul următor.
      if (!res.write(chunk)) await once(res, 'drain');
    }
    res.end();
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') {
      console.error(`[export.csv] dataset ${dataset.id}:`, error);
    }
    res.destroy(error);
  }
});
