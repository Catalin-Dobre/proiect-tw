import { sequelize } from '../../src/config/database.js';

// Helperi pentru testele modulului datasets.

/** Parcurge toate paginile prin API și întoarce id-urile, în ordinea primită. */
export async function walkRecords(agent, datasetId, params = {}) {
  const ids = [];
  let cursor;
  for (let page = 0; page < 10_000; page += 1) {
    const res = await agent
      .get(`/api/datasets/${datasetId}/records`)
      .query(cursor ? { ...params, cursor } : params);
    if (res.status !== 200) {
      throw new Error(`Pagina ${page}: ${res.status} ${JSON.stringify(res.body)}`);
    }
    ids.push(...res.body.data.map((row) => row.id));
    cursor = res.body.page.nextCursor;
    if (!cursor) return ids;
  }
  throw new Error('Paginarea nu s-a terminat');
}

const FILTER_TESTS = {
  dateFrom: (row, value) => row.date >= value,
  dateTo: (row, value) => row.date <= value,
  region: (row, value) => row.region === value,
  category: (row, value) => row.category === value,
  product: (row, value) => row.product === value,
  channel: (row, value) => row.channel === value,
};

/**
 * Ordinea așteptată, calculată independent de codul testat: citește tot setul (mic) și
 * filtrează și sortează în JavaScript după (coloană, id).
 */
export async function expectedIds(datasetId, { sort = '-date', ...filters } = {}) {
  const rows = await sequelize.query('SELECT * FROM records WHERE datasetId = ?', {
    replacements: [datasetId],
    type: 'SELECT',
  });
  const descending = sort.startsWith('-');
  const column = sort.replace(/^-/, '');
  const sign = descending ? -1 : 1;

  return rows
    .filter((row) => Object.entries(filters).every(([key, value]) => FILTER_TESTS[key](row, value)))
    .sort((a, b) => {
      if (a[column] < b[column]) return -sign;
      if (a[column] > b[column]) return sign;
      return (a.id - b.id) * sign;
    })
    .map((row) => row.id);
}
