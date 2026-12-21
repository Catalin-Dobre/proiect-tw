// Scenariile suplimentare din docs/capacity.md. Se aleg cu SCENARIO; run.js pregătește
// simulatorul de cursuri și datele, apoi verifică rezultatul.
//
//   rates-down    serviciul de cursuri nu răspunde (simulator în error500 sau timeout), cache gol:
//                 cererile de curs primesc 502 într-un timp limitat, iar listările de alături
//                 nu sunt încetinite.
//   rates-burst   20 de utilizatori cer același curs deodată, cu cache gol: run.js numără
//                 apelurile ajunse la serviciul extern.
//   double-click  20 de utilizatori trimit `submit` pe aceleași analize, în același timp:
//                 pe fiecare analiză reușește exact o cerere, restul primesc 409.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { BASE_URL, countError, jsonParams, login, params, query } from './lib/common.js';

const SCENARIO = __ENV.SCENARIO;
const VUS = Number(__ENV.VUS || 20);

const submitOk = new Counter('submit_ok');
const submitConflict = new Counter('submit_conflict');
const submitOther = new Counter('submit_other');

const SCENARIOS = {
  'rates-down': {
    // Cererile de curs pornesc după 10 s de listări, ca listările să aibă și o perioadă de referință.
    rates: {
      executor: 'per-vu-iterations',
      vus: 5,
      iterations: 2,
      startTime: '10s',
      exec: 'ratesDown',
      maxDuration: '1m',
    },
    background: {
      executor: 'constant-vus',
      vus: 5,
      duration: __ENV.DURATION || '35s',
      exec: 'background',
    },
  },
  'rates-burst': {
    burst: { executor: 'per-vu-iterations', vus: VUS, iterations: 1, exec: 'ratesBurst' },
  },
  'double-click': {
    clicks: { executor: 'per-vu-iterations', vus: VUS, iterations: 1, exec: 'doubleClick' },
  },
};

if (!SCENARIOS[SCENARIO]) {
  throw new Error(`SCENARIO trebuie să fie unul dintre: ${Object.keys(SCENARIOS).join(', ')}`);
}

export const options = {
  scenarios: SCENARIOS[SCENARIO],
  thresholds: {
    // Submetricile citite de run.js.
    'http_req_duration{op:rates}': ['max>=0'],
    'http_req_duration{op:list}': ['max>=0'],
    'http_req_duration{op:list,phase:before}': ['max>=0'],
    'http_req_duration{op:list,phase:during}': ['max>=0'],
    'http_reqs{op:rates}': ['count>=0'],
    'errors_502{op:rates}': ['count>=0'],
    'http_req_failed{op:list}': ['rate>=0'],
    submit_ok: ['count>=0'],
    submit_conflict: ['count>=0'],
    submit_other: ['count>=0'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  const cookie = login('ana@example.com');
  const datasets = http.get(`${BASE_URL}/api/datasets`, params(cookie)).json('data');
  const big = [...datasets].sort((a, b) => b.rowCount - a.rowCount)[0];
  return { cookie, bigId: big.id, startedAt: Date.now() };
}

// --- rates-down ------------------------------------------------------------------------------

export function ratesDown(data) {
  const tags = { op: 'rates' };
  const response = http.get(
    `${BASE_URL}/api/rates${query({ base: 'EUR', quote: 'USD' })}`,
    params(data.cookie, tags),
  );
  countError(response, tags);
  check(response, { 'curs indisponibil -> 502': (r) => r.status === 502 });
}

// Listări continue. Faza `before` = primele 10 s, când nu există cereri de curs.
export function background(data) {
  const phase = Date.now() - data.startedAt < 10000 ? 'before' : 'during';
  const tags = { op: 'list', phase };
  const response = http.get(
    `${BASE_URL}/api/datasets/${data.bigId}/records${query({ sort: '-date', limit: 50 })}`,
    params(data.cookie, tags),
  );
  countError(response, tags);
  check(response, { 'listare 200': (r) => r.status === 200 });
  sleep(0.2);
}

// --- rates-burst -----------------------------------------------------------------------------

export function ratesBurst(data) {
  const tags = { op: 'rates' };
  const response = http.get(
    `${BASE_URL}/api/rates${query({ base: 'EUR', quote: 'GBP' })}`,
    params(data.cookie, tags),
  );
  countError(response, tags);
  check(response, { 'curs 200': (r) => r.status === 200 });
}

// --- double-click ----------------------------------------------------------------------------

// Fiecare utilizator trimite deodată (http.batch) `submit` pe toate analizele, cu versiunea 1.
export function doubleClick(data) {
  const ids = (__ENV.ANALYSIS_IDS || '').split(',').filter(Boolean);
  if (ids.length === 0) throw new Error('Lipsește ANALYSIS_IDS (îl dă run.js).');
  const body = JSON.stringify({ action: 'submit', version: 1 });
  const responses = http.batch(
    ids.map((id) => [
      'POST',
      `${BASE_URL}/api/analyses/${id}/transitions`,
      body,
      jsonParams(data.cookie, { op: 'transition' }),
    ]),
  );
  for (const response of responses) {
    if (response.status === 200) submitOk.add(1);
    else if (response.status === 409) submitConflict.add(1);
    else submitOther.add(1);
  }
}

export function handleSummary(summary) {
  const file = __ENV.SUMMARY_FILE || `scenario-${SCENARIO}.json`;
  return { stdout: `Rezumat scris în ${file}\n`, [file]: JSON.stringify(summary, null, 2) };
}
