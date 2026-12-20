import { ForeignKeyConstraintError, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { AppError } from '../../utils/AppError.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import { buildWhere, parseSort } from './datasetFilters.js';
import { Dataset, Record } from './dataset.model.js';

const RECORD_COLUMNS = 'id, date, region, category, product, channel, quantity, unitPriceCents';

const DATASET_FIELDS = ['id', 'name', 'description', 'source', 'currency', 'rowCount', 'createdBy'];

const toPublicDataset = (dataset) => {
  const plain = dataset.get ? dataset.get({ plain: true }) : dataset;
  return Object.fromEntries(DATASET_FIELDS.map((field) => [field, plain[field]]));
};

const notFound = () => new AppError('NOT_FOUND', 'Setul de date nu există');

// ---------------------------------------------------------------------------------------------
// Catalog (F3)

export async function listDatasets() {
  const datasets = await Dataset.findAll({ order: [['id', 'ASC']] });
  return datasets.map(toPublicDataset);
}

/** Setul de date sau 404. Folosit și de celelalte module (de exemplu analyses). */
export async function getDataset(id) {
  const dataset = await Dataset.findByPk(id);
  if (!dataset) throw notFound();
  return toPublicDataset(dataset);
}

export async function datasetExists(id) {
  return (await Dataset.count({ where: { id } })) > 0;
}

const duplicateName = () => new AppError('CONFLICT', 'Există deja un set de date cu acest nume');

// rowCount și createdBy le stabilește serverul (F3.2): setul creat prin API e gol.
export async function createDataset(actor, input) {
  try {
    // Câmpurile opționale lipsă devin null explicit, ca răspunsul să aibă mereu toate câmpurile.
    const dataset = await Dataset.create({
      description: null,
      source: null,
      ...input,
      rowCount: 0,
      createdBy: actor.id,
    });
    return toPublicDataset(dataset);
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw duplicateName();
    throw error;
  }
}

export async function updateDataset(id, changes) {
  return sequelize.transaction(async (transaction) => {
    const dataset = await Dataset.findByPk(id, { transaction });
    if (!dataset) throw notFound();

    // F3.5: moneda unui set cu înregistrări nu se schimbă, pentru că ar schimba sensul sumelor.
    if (changes.currency !== undefined && changes.currency !== dataset.currency) {
      const hasRecords = await Record.findOne({
        where: { datasetId: id },
        attributes: ['id'],
        transaction,
      });
      if (hasRecords) {
        throw new AppError('CONFLICT', 'Moneda nu se poate schimba: setul are înregistrări');
      }
    }

    try {
      await dataset.update(changes, { transaction });
    } catch (error) {
      if (error instanceof UniqueConstraintError) throw duplicateName();
      throw error;
    }
    return toPublicDataset(dataset);
  });
}

// Înregistrările se șterg prin CASCADE. Dacă setul are analize, cheia străină RESTRICT din
// tabela analyses blochează ștergerea, iar baza de date e ultima protecție (F3.4).
export async function deleteDataset(id) {
  const dataset = await Dataset.findByPk(id);
  if (!dataset) throw notFound();
  try {
    await dataset.destroy();
  } catch (error) {
    if (error instanceof ForeignKeyConstraintError) {
      throw new AppError('CONFLICT', 'Setul de date are analize atașate și nu se poate șterge');
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------
// Înregistrări: paginare keyset (F1.1–F1.4)

// SQL-ul pentru o pagină ordonată după (coloană, id), în aceeași direcție. `after` e ultimul
// rând primit: pagina începe strict după el, deci niciun rând nu se pierde și niciunul nu se
// repetă. Exportat ca benchmark-ul DBP să analizeze exact interogarea aplicației.
export function recordsQuery(datasetId, filters, sort, after, limit) {
  const { column, descending } = parseSort(sort);
  const { clauses, values } = buildWhere(datasetId, filters);
  const direction = descending ? 'DESC' : 'ASC';

  if (after) {
    clauses.push(`(${column}, id) ${descending ? '<' : '>'} (?, ?)`);
    values.push(after.value, after.id);
  }

  return {
    sql: `SELECT ${RECORD_COLUMNS} FROM records
     WHERE ${clauses.join(' AND ')}
     ORDER BY ${column} ${direction}, id ${direction}
     LIMIT ?`,
    values: [...values, limit],
  };
}

async function fetchPage(datasetId, filters, sort, after, limit) {
  const { sql, values } = recordsQuery(datasetId, filters, sort, after, limit);
  return sequelize.query(sql, { replacements: values, type: 'SELECT' });
}

export async function listRecords(datasetId, { filters, sort, limit, cursor }) {
  await getDataset(datasetId);
  const after = cursor ? decodeCursor(cursor, { sort, filters }) : null;

  // Un rând în plus arată dacă mai există o pagină, fără o numărare separată.
  const rows = await fetchPage(datasetId, filters, sort, after, limit + 1);
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;

  let nextCursor = null;
  if (hasMore) {
    const last = data[data.length - 1];
    const { column } = parseSort(sort);
    nextCursor = encodeCursor({ sort, value: last[column], id: last.id, filters });
  }
  return { data, page: { limit, nextCursor } };
}

// Toate rândurile filtrate, în loturi, cu aceeași paginare keyset. Folosit de export:
// în memorie stă un singur lot odată (F4.5).
export async function* iterateRecords(datasetId, { filters, sort, batchSize = 1_000 }) {
  const { column } = parseSort(sort);
  let after = null;
  for (;;) {
    const rows = await fetchPage(datasetId, filters, sort, after, batchSize);
    if (rows.length > 0) yield rows;
    if (rows.length < batchSize) return;
    const last = rows[rows.length - 1];
    after = { value: last[column], id: last.id };
  }
}

// ---------------------------------------------------------------------------------------------
// Agregări în SQL (F1.5). Expresiile vin din liste fixe, nu din cerere.

export const GROUP_BY = Object.freeze({
  none: null,
  month: 'substr(date, 1, 7)',
  region: 'region',
  category: 'category',
  channel: 'channel',
});

export const METRICS = Object.freeze({
  revenue: 'COALESCE(SUM(quantity * unitPriceCents), 0)',
  avgRevenue: 'CAST(ROUND(AVG(quantity * unitPriceCents)) AS INTEGER)',
  quantity: 'COALESCE(SUM(quantity), 0)',
  count: 'COUNT(*)',
});

const MONEY_METRICS = new Set(['revenue', 'avgRevenue']);

// SQL-ul agregării. Exportat, ca și recordsQuery, pentru benchmark-ul DBP.
export function aggregateQuery(datasetId, filters, groupBy, metric) {
  const { clauses, values } = buildWhere(datasetId, filters);
  const keyExpression = GROUP_BY[groupBy];
  const where = clauses.join(' AND ');

  const sql = keyExpression
    ? `SELECT ${keyExpression} AS key, ${METRICS[metric]} AS value FROM records
       WHERE ${where} GROUP BY key ORDER BY key ASC`
    : `SELECT NULL AS key, ${METRICS[metric]} AS value FROM records WHERE ${where}`;
  return { sql, values };
}

export async function aggregate(datasetId, { filters, groupBy, metric }) {
  const dataset = await getDataset(datasetId);
  const { sql, values } = aggregateQuery(datasetId, filters, groupBy, metric);
  const groups = await sequelize.query(sql, { replacements: values, type: 'SELECT' });
  return {
    groupBy,
    metric,
    currency: MONEY_METRICS.has(metric) ? dataset.currency : null,
    groups: groups.map(({ key, value }) => ({ key, value })),
  };
}
