// Testul de încărcare: mixul de operații din docs/capacity.md.
//   ~70% listări (1–3 pagini cu cursor), ~20% agregări, ~10% scrieri (analize).
// Se rulează prin run.js, care pornește serverul și dă variabilele. Direct:
//   k6 run -e BASE_URL=http://localhost:3300 -e SEED_PASSWORD=... -e VUS=20 loadtest/mix.js
//
// Variabile: VUS (utilizatori simultani), DURATION (durata măsurată), WARMUP (încălzirea, nu se
// numără), THINK (timpul mediu de gândire, în secunde; 0 = fără pauze, pentru saturație),
// SUMMARY_FILE (unde se scrie rezumatul JSON), RUN_ID (face unice numele analizelor).
import http from 'k6/http';
import { check, sleep } from 'k6';
import {
  BASE_URL,
  chance,
  countError,
  jsonParams,
  login,
  params,
  parseData,
  pick,
  query,
} from './lib/common.js';

const VUS = Number(__ENV.VUS || 20);
const DURATION = __ENV.DURATION || '3m';
const WARMUP = __ENV.WARMUP || '30s';
const THINK = Number(__ENV.THINK ?? 4);
const RUN_ID = __ENV.RUN_ID || String(Date.now());

// Pragurile sunt obiectivele din capacity.md. Ele creează și submetricile pe tip de operație;
// se aplică doar scenariului `main`, deci încălzirea nu se numără.
const MAIN = 'scenario:main';
export const options = {
  scenarios: {
    warmup: { executor: 'constant-vus', vus: VUS, duration: WARMUP, gracefulStop: '5s' },
    main: {
      executor: 'constant-vus',
      vus: VUS,
      duration: DURATION,
      startTime: WARMUP,
      gracefulStop: '10s',
    },
  },
  thresholds: {
    [`http_req_duration{${MAIN},op:list}`]: ['p(95)<500'],
    [`http_req_duration{${MAIN},op:aggregate}`]: ['p(95)<1000'],
    [`http_req_duration{${MAIN},op:write}`]: ['p(95)<1000'],
    [`http_req_failed{${MAIN}}`]: ['rate<0.01'],
    [`http_reqs{${MAIN}}`]: ['count>0'],
    [`http_reqs{${MAIN},op:list}`]: ['count>=0'],
    [`http_reqs{${MAIN},op:aggregate}`]: ['count>=0'],
    [`http_reqs{${MAIN},op:write}`]: ['count>=0'],
    ...Object.fromEntries(
      [0, 400, 401, 403, 404, 409, 429, 500, 502, 503, 'other'].map((status) => [
        `errors_${status}{${MAIN}}`,
        ['count>=0'],
      ]),
    ),
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

const GROUP_BY = ['month', 'region', 'category', 'channel', 'none'];
const METRICS = ['revenue', 'avgRevenue', 'quantity', 'count'];
const SORTS = ['-date', 'date', '-quantity', 'quantity', '-unitPriceCents', 'unitPriceCents'];
const YEARS = ['2023', '2024', '2025'];

// ---------------------------------------------------------------------------------------------
// Pregătire: o sesiune pentru fiecare analist și valorile reale pentru filtre.
// Login-ul se face o singură dată, aici: bcrypt e scump și nu face parte din mix.

export function setup() {
  const sessions = [login('ana@example.com'), login('bob@example.com')];
  const cookie = sessions[0];

  const datasets = parseData(http.get(`${BASE_URL}/api/datasets`, params(cookie)));
  if (!datasets?.length) throw new Error('Nu există seturi de date: rulați seed-ul.');
  const sorted = [...datasets].sort((a, b) => b.rowCount - a.rowCount);

  const keys = (groupBy) =>
    parseData(
      http.get(
        `${BASE_URL}/api/datasets/${sorted[0].id}/aggregate${query({ groupBy, metric: 'count' })}`,
        params(cookie),
      ),
    ).groups.map((group) => group.key);

  const firstPage = parseData(
    http.get(`${BASE_URL}/api/datasets/${sorted[0].id}/records?limit=100`, params(cookie)),
  );
  const products = [...new Set(firstPage.map((row) => row.product))];

  return {
    sessions,
    // Fiecare rulare k6 (fiecare nivel) are alt marcaj, ca numele analizelor să nu se repete
    // între niveluri: același nume la același proprietar ar primi corect 409.
    stamp: Date.now().toString(36),
    bigId: sorted[0].id,
    smallId: sorted[sorted.length - 1].id,
    regions: keys('region'),
    categories: keys('category'),
    products,
  };
}

// ---------------------------------------------------------------------------------------------

// Starea fiecărui utilizator virtual: analizele lui în DRAFT, cu versiunea curentă.
const drafts = [];
let created = 0;

export default function (data) {
  const cookie = data.sessions[__VU % data.sessions.length];
  const roll = Math.random();
  if (roll < 0.7) browse(data, cookie);
  else if (roll < 0.9) aggregate(data, cookie);
  else write(data, cookie);

  // Pauza medie este THINK, cu variație ±50%, ca utilizatorii să nu fie sincronizați.
  if (THINK > 0) sleep(THINK * (0.5 + Math.random()));
}

function randomFilters(data) {
  const filters = {};
  if (chance(0.4)) filters.region = pick(data.regions);
  if (chance(0.3)) filters.category = pick(data.categories);
  if (chance(0.3)) filters.channel = pick(['online', 'store']);
  if (chance(0.1)) filters.product = pick(data.products);
  if (chance(0.3)) {
    const year = pick(YEARS);
    const from = 1 + Math.floor(Math.random() * 10);
    const to = from + 1 + Math.floor(Math.random() * 2);
    filters.dateFrom = `${year}-${String(from).padStart(2, '0')}-01`;
    filters.dateTo = `${year}-${String(to).padStart(2, '0')}-28`;
  }
  return filters;
}

const datasetId = (data) => (chance(0.8) ? data.bigId : data.smallId);

function request(method, url, body, cookie, op) {
  const tags = { op };
  const response =
    body === undefined
      ? http.request(method, url, null, params(cookie, tags))
      : http.request(method, url, JSON.stringify(body), jsonParams(cookie, tags));
  countError(response, tags);
  return response;
}

// Listare: prima pagină, apoi încă 0–2 pagini cu cursorul primit.
function browse(data, cookie) {
  const id = datasetId(data);
  const base = { ...randomFilters(data), sort: pick(SORTS), limit: 50 };
  const pages = 1 + Math.floor(Math.random() * 3);
  let cursor = null;
  for (let page = 0; page < pages; page += 1) {
    const response = request(
      'GET',
      `${BASE_URL}/api/datasets/${id}/records${query({ ...base, cursor })}`,
      undefined,
      cookie,
      'list',
    );
    check(response, { 'listare 200': (r) => r.status === 200 });
    if (response.status !== 200) return;
    cursor = response.json('page.nextCursor');
    if (!cursor) return;
    if (THINK > 0) sleep(Math.min(1, THINK / 4) * Math.random());
  }
}

function aggregate(data, cookie) {
  const response = request(
    'GET',
    `${BASE_URL}/api/datasets/${datasetId(data)}/aggregate${query({
      ...randomFilters(data),
      groupBy: pick(GROUP_BY),
      metric: pick(METRICS),
    })}`,
    undefined,
    cookie,
    'aggregate',
  );
  check(response, { 'agregare 200': (r) => r.status === 200 });
}

function analysisConfig(data) {
  const filters = chance(0.5) ? { region: pick(data.regions) } : {};
  return {
    filters,
    groupBy: pick(GROUP_BY),
    metric: pick(METRICS),
    chartType: pick(['bar', 'line', 'pie']),
  };
}

// Scriere: o analiză nouă sau editarea uneia proprii în DRAFT (cu versiunea curentă).
function write(data, cookie) {
  if (drafts.length === 0 || chance(0.5)) {
    created += 1;
    const response = request(
      'POST',
      `${BASE_URL}/api/analyses`,
      {
        name: `k6 ${RUN_ID} ${data.stamp} vu${__VU} #${created}`,
        datasetId: datasetId(data),
        config: analysisConfig(data),
      },
      cookie,
      'write',
    );
    check(response, { 'creare 201': (r) => r.status === 201 });
    if (response.status === 201) {
      const analysis = parseData(response);
      drafts.push({ id: analysis.id, version: analysis.version });
    }
    return;
  }

  const index = Math.floor(Math.random() * drafts.length);
  const draft = drafts[index];
  const response = request(
    'PATCH',
    `${BASE_URL}/api/analyses/${draft.id}`,
    { config: analysisConfig(data), version: draft.version },
    cookie,
    'write',
  );
  check(response, { 'editare 200': (r) => r.status === 200 });
  if (response.status === 200) draft.version = parseData(response).version;
  else drafts.splice(index, 1);
}

// Rezumatul complet merge în fișierul JSON citit de run.js; pe ecran, doar o linie.
export function handleSummary(summary) {
  const out = { stdout: `Rezumat scris în ${__ENV.SUMMARY_FILE || 'summary.json'}\n` };
  out[__ENV.SUMMARY_FILE || 'summary.json'] = JSON.stringify(summary, null, 2);
  return out;
}
