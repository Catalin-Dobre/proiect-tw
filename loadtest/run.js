// Rulează tot testul de încărcare cu o singură comandă, din rădăcina repo-ului:
//   node loadtest/run.js
//
// 1. Creează o bază separată (loadtest/.data/loadtest.sqlite) cu migrările și seed-ul.
// 2. Pornește simulatorul de cursuri și serverul în producție, cu măsurarea resurselor.
// 3. Rulează mixul (mix.js) pe nivelurile 5 / 20 / 40, plus saturația (40, fără timp de gândire).
// 4. Rulează scenariile suplimentare (scenarios.js) și le verifică.
// 5. Scrie rezumatul în loadtest/results/latest.md și latest.json.
//
// Variabile (toate opționale): LT_LEVELS (implicit "5,20,40"), LT_DURATION ("3m"),
// LT_WARMUP ("30s"), LT_THINK (4, secunde), LT_SAT_VUS (40), LT_SAT_DURATION ("2m"),
// LT_PORT (3300), LT_SIM_PORT (4310), K6_BIN (calea către k6, dacă nu e în PATH).
// Secretul de sesiune și parola conturilor de test se generează la fiecare rulare,
// deci nu e nevoie de server/.env.
import { execFileSync, fork, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const ROOT = path.resolve(import.meta.dirname, '..');
const SERVER_DIR = path.join(ROOT, 'server');
const DATA_DIR = path.join(import.meta.dirname, '.data');
const RESULTS_DIR = path.join(import.meta.dirname, 'results');
const DB_FILE = path.join(DATA_DIR, 'loadtest.sqlite');

const config = {
  levels: (process.env.LT_LEVELS ?? '5,20,40').split(',').filter(Boolean).map(Number),
  duration: process.env.LT_DURATION ?? '3m',
  warmup: process.env.LT_WARMUP ?? '30s',
  think: Number(process.env.LT_THINK ?? 4),
  saturationVus: Number(process.env.LT_SAT_VUS ?? 40),
  saturationDuration: process.env.LT_SAT_DURATION ?? '2m',
  port: Number(process.env.LT_PORT ?? 3300),
  simulatorPort: Number(process.env.LT_SIM_PORT ?? 4310),
};
const BASE_URL = `http://localhost:${config.port}`;
const SIMULATOR_URL = `http://127.0.0.1:${config.simulatorPort}`;
const RUN_ID = new Date().toISOString().replace(/[:.]/g, '-');

const secrets = {
  JWT_SECRET: randomBytes(48).toString('base64url'),
  SEED_PASSWORD: `Lt-${randomBytes(12).toString('base64url')}`,
};

// Aceleași setări pentru seed și server. Cursurile au valorile implicite ale aplicației,
// ca scenariul „serviciu căzut” să măsoare configurația reală.
const serverEnv = {
  ...process.env,
  ...secrets,
  NODE_ENV: 'production',
  PORT: String(config.port),
  DB_STORAGE: DB_FILE,
  RATES_API_URL: SIMULATOR_URL,
  RATES_TIMEOUT_MS: '3000',
  RATES_RETRIES: '2',
  RATES_RETRY_DELAY_MS: '200',
};
const RATES_BOUND_MS = 3 * 3000 + 2 * 200;

// ---------------------------------------------------------------------------------------------

function k6Binary() {
  if (process.env.K6_BIN) return process.env.K6_BIN;
  const windows = 'C:\\Program Files\\k6\\k6.exe';
  try {
    execFileSync('k6', ['version'], { stdio: 'ignore' });
    return 'k6';
  } catch {
    if (process.platform === 'win32' && existsSync(windows)) return windows;
    throw new Error('Nu găsesc k6. Instalați-l (winget install k6) sau setați K6_BIN.');
  }
}

function log(message) {
  console.log(`[${new Date().toLocaleTimeString('ro-RO')}] ${message}`);
}

function runNpm(script) {
  execFileSync('npm', ['run', script], {
    cwd: SERVER_DIR,
    env: { ...serverEnv, NODE_ENV: 'development' },
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });
}

async function waitFor(url) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.status < 500) return;
    } catch {
      // încă pornește
    }
    await delay(200);
  }
  throw new Error(`Nu răspunde: ${url}`);
}

// Serverul rulează ca proces copil, cu IPC pentru măsurători.
let requestId = 0;
function ask(child, message) {
  const id = (requestId += 1);
  return new Promise((resolve) => {
    const listener = (reply) => {
      if (reply?.id !== id) return;
      child.off('message', listener);
      resolve(reply);
    };
    child.on('message', listener);
    child.send({ ...message, id });
  });
}

function runK6(k6, script, env, summaryFile) {
  const args = ['run', '--quiet'];
  for (const [key, value] of Object.entries(env)) args.push('-e', `${key}=${value}`);
  args.push('-e', `SUMMARY_FILE=${summaryFile}`, '-e', `BASE_URL=${BASE_URL}`);
  args.push('-e', `SEED_PASSWORD=${secrets.SEED_PASSWORD}`, '-e', `RUN_ID=${RUN_ID}`);
  args.push(path.join(import.meta.dirname, script));
  return new Promise((resolve, reject) => {
    const child = spawn(k6, args, { stdio: ['ignore', 'inherit', 'inherit'] });
    child.on('error', reject);
    // Codul 99 înseamnă praguri depășite: e un rezultat, nu o eroare a rulării.
    child.on('exit', (code) => {
      if (code !== 0 && code !== 99) reject(new Error(`k6 a ieșit cu codul ${code}`));
      else resolve({ thresholdsPassed: code === 0, summary: readJson(summaryFile) });
    });
  });
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

async function login(email) {
  const response = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: secrets.SEED_PASSWORD }),
  });
  if (!response.ok) throw new Error(`Login eșuat: ${response.status}`);
  return response.headers.get('set-cookie').split(';')[0];
}

async function apiCall(cookie, method, url, body) {
  const response = await fetch(`${BASE_URL}${url}`, {
    method,
    headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, data: (await response.json().catch(() => null))?.data };
}

const setSimulatorMode = (mode) =>
  fetch(`${SIMULATOR_URL}/__mode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });

const simulatorCalls = async () => (await (await fetch(`${SIMULATOR_URL}/__calls`)).json()).calls;

// ---------------------------------------------------------------------------------------------
// Citirea rezumatelor k6.

const metric = (summary, name) => summary.metrics[name]?.values;
const ms = (value) => (value === undefined ? null : Math.round(value * 10) / 10);

function durationStats(summary, name) {
  const values = metric(summary, name);
  if (!values) return null;
  return {
    p50: ms(values.med),
    p95: ms(values['p(95)']),
    p99: ms(values['p(99)']),
    max: ms(values.max),
  };
}

function mixResult(summary, durationSeconds) {
  const main = 'scenario:main';
  const count = (name) => metric(summary, name)?.count ?? 0;
  const requests = count(`http_reqs{${main}}`);
  const errors = {};
  for (const status of [
    '0',
    '400',
    '401',
    '403',
    '404',
    '409',
    '429',
    '500',
    '502',
    '503',
    'other',
  ]) {
    const value = count(`errors_${status}{${main}}`);
    if (value > 0) errors[status] = value;
  }
  const ops = {};
  for (const op of ['list', 'aggregate', 'write']) {
    ops[op] = {
      requests: count(`http_reqs{${main},op:${op}}`),
      ...durationStats(summary, `http_req_duration{${main},op:${op}}`),
    };
  }
  return {
    requests,
    rps: Math.round((requests / durationSeconds) * 10) / 10,
    errorRate: metric(summary, `http_req_failed{${main}}`)?.rate ?? 0,
    errors,
    ops,
  };
}

const seconds = (text) => {
  const match = /^(\d+)(s|m)$/.exec(text);
  if (!match) throw new Error(`Durată invalidă: ${text} (exemple: 30s, 3m)`);
  return Number(match[1]) * (match[2] === 'm' ? 60 : 1);
};

// ---------------------------------------------------------------------------------------------

async function main() {
  const k6 = k6Binary();
  mkdirSync(DATA_DIR, { recursive: true });
  mkdirSync(RESULTS_DIR, { recursive: true });

  log('Pregătesc baza separată (migrări + seed)…');
  rmSync(DB_FILE, { force: true });
  runNpm('db:migrate');
  runNpm('db:seed');

  log('Pornesc simulatorul de cursuri și serverul în producție…');
  const simulator = fork(path.join(SERVER_DIR, 'src/modules/integrations/simulatorServer.js'), [], {
    env: { ...process.env, SIMULATOR_PORT: String(config.simulatorPort), SIMULATOR_MODE: 'ok' },
    stdio: 'ignore',
  });
  const serverLog = [];
  const server = fork(path.join(import.meta.dirname, 'lib/server-with-metrics.js'), [], {
    cwd: SERVER_DIR,
    env: serverEnv,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  server.stdout.on('data', (chunk) => serverLog.push(String(chunk)));
  server.stderr.on('data', (chunk) => serverLog.push(String(chunk)));

  const stop = () => {
    server.kill();
    simulator.kill();
  };
  process.on('SIGINT', () => {
    stop();
    process.exit(130);
  });

  try {
    await waitFor(`${SIMULATOR_URL}/__calls`);
    await waitFor(`${BASE_URL}/api/health`);
    const { sqlite } = await ask(server, { type: 'env' });

    const results = {
      runId: RUN_ID,
      date: new Date().toISOString(),
      config,
      environment: {
        cpu: os.cpus()[0]?.model.trim(),
        cores: os.cpus().length,
        memoryGb: Math.round(os.totalmem() / 1024 ** 3),
        os: `${os.type()} ${os.release()} (${os.arch()})`,
        node: process.version,
        sqlite,
        k6: execFileSync(k6, ['version']).toString().trim().split('\n')[0],
        database: 'fișier SQLite local, aceeași mașină cu k6',
      },
      levels: [],
      scenarios: {},
    };

    // --- Nivelurile -----------------------------------------------------------------------
    const runs = [
      ...config.levels.map((vus) => ({ name: `${vus} utilizatori`, vus, think: config.think })),
      // LT_SAT_VUS=0 sare peste saturație.
      ...(config.saturationVus > 0
        ? [
            {
              name: `saturație (${config.saturationVus}, fără pauze)`,
              vus: config.saturationVus,
              think: 0,
              duration: config.saturationDuration,
            },
          ]
        : []),
    ];
    for (const run of runs) {
      const duration = run.duration ?? config.duration;
      log(`Nivel: ${run.name}, ${config.warmup} încălzire + ${duration} măsurat…`);
      const started = Date.now();
      const file = path.join(DATA_DIR, `mix-${run.vus}-${run.think}.json`);
      const k6Run = await runK6(
        k6,
        'mix.js',
        { VUS: run.vus, THINK: run.think, DURATION: duration, WARMUP: config.warmup },
        file,
      );
      const mainFrom = started + seconds(config.warmup) * 1000;
      const { stats } = await ask(server, { type: 'stats', from: mainFrom, to: Date.now() });
      results.levels.push({
        name: run.name,
        vus: run.vus,
        think: run.think,
        duration,
        thresholdsPassed: k6Run.thresholdsPassed,
        ...mixResult(k6Run.summary, seconds(duration)),
        resources: stats,
      });
    }

    // --- Scenariile -----------------------------------------------------------------------
    for (const mode of ['error500', 'timeout']) {
      log(`Scenariu: serviciul de cursuri căzut (${mode})…`);
      await setSimulatorMode(mode);
      const file = path.join(DATA_DIR, `scenario-rates-down-${mode}.json`);
      const { summary } = await runK6(k6, 'scenarios.js', { SCENARIO: 'rates-down' }, file);
      results.scenarios[`rates-down-${mode}`] = {
        ratesRequests: metric(summary, 'http_reqs{op:rates}')?.count ?? 0,
        rates502: metric(summary, 'errors_502{op:rates}')?.count ?? 0,
        ratesDuration: durationStats(summary, 'http_req_duration{op:rates}'),
        boundMs: RATES_BOUND_MS,
        listBefore: durationStats(summary, 'http_req_duration{op:list,phase:before}'),
        listDuring: durationStats(summary, 'http_req_duration{op:list,phase:during}'),
        listErrorRate: metric(summary, 'http_req_failed{op:list}')?.rate ?? 0,
      };
    }
    await setSimulatorMode('ok');

    log('Scenariu: același curs cerut de 20 de utilizatori deodată…');
    {
      const before = await simulatorCalls();
      const file = path.join(DATA_DIR, 'scenario-rates-burst.json');
      const { summary } = await runK6(
        k6,
        'scenarios.js',
        { SCENARIO: 'rates-burst', VUS: 20 },
        file,
      );
      results.scenarios['rates-burst'] = {
        requests: metric(summary, 'http_reqs{op:rates}')?.count ?? 0,
        failed: Object.keys(summary.metrics)
          .filter((name) => name.startsWith('errors_') && name.includes('op:rates'))
          .reduce((sum, name) => sum + (summary.metrics[name].values.count ?? 0), 0),
        externalCalls: (await simulatorCalls()) - before,
        duration: durationStats(summary, 'http_req_duration{op:rates}'),
      };
    }

    log('Scenariu: dublu-click pe tranziții (20 de utilizatori, 20 de analize)…');
    {
      const cookie = await login('ana@example.com');
      const datasets = (await apiCall(cookie, 'GET', '/api/datasets')).data;
      const ids = [];
      for (let index = 0; index < 20; index += 1) {
        const created = await apiCall(cookie, 'POST', '/api/analyses', {
          name: `dublu-click ${RUN_ID} #${index + 1}`,
          datasetId: datasets[0].id,
          config: { filters: {}, groupBy: 'region', metric: 'count', chartType: 'bar' },
        });
        if (created.status !== 201) throw new Error(`Analiza nu s-a creat: ${created.status}`);
        ids.push(created.data.id);
      }
      const file = path.join(DATA_DIR, 'scenario-double-click.json');
      const { summary } = await runK6(
        k6,
        'scenarios.js',
        { SCENARIO: 'double-click', VUS: 20, ANALYSIS_IDS: ids.join(',') },
        file,
      );
      // Verificarea pe server: fiecare analiză e SUBMITTED, cu versiunea 2 și un singur rând
      // de istoric pentru submit.
      let consistent = 0;
      for (const id of ids) {
        const analysis = (await apiCall(cookie, 'GET', `/api/analyses/${id}`)).data;
        const history = (await apiCall(cookie, 'GET', `/api/analyses/${id}/history`)).data ?? [];
        const submits = history.filter((row) => row.toStatus === 'SUBMITTED').length;
        if (analysis.status === 'SUBMITTED' && analysis.version === 2 && submits === 1) {
          consistent += 1;
        }
      }
      results.scenarios['double-click'] = {
        analyses: ids.length,
        requests: ids.length * 20,
        ok: metric(summary, 'submit_ok')?.count ?? 0,
        conflict: metric(summary, 'submit_conflict')?.count ?? 0,
        other: metric(summary, 'submit_other')?.count ?? 0,
        consistentAnalyses: consistent,
      };
    }

    const logText = serverLog.join('');
    // Logul complet rămâne local (.data/), pentru depanare; în raport intră doar numărătorile.
    writeFileSync(path.join(DATA_DIR, 'server.log'), logText);
    results.serverLog = {
      internalErrors: (logText.match(/^\[(GET|POST|PATCH|DELETE) /gm) ?? []).length,
      sqliteBusy: (logText.match(/SQLITE_BUSY/g) ?? []).length,
    };

    writeFileSync(path.join(RESULTS_DIR, 'latest.json'), `${JSON.stringify(results, null, 2)}\n`);
    writeFileSync(path.join(RESULTS_DIR, 'latest.md'), report(results));
    log('Gata: loadtest/results/latest.md');
  } finally {
    stop();
  }
}

// ---------------------------------------------------------------------------------------------
// Raportul Markdown.

const fmt = (value) => (value === null || value === undefined ? '—' : String(value));
const percent = (rate) => `${(rate * 100).toFixed(2)}%`;
const yes = (ok) => (ok ? 'da' : 'nu');

function report(results) {
  const { environment: env, config: cfg } = results;
  const lines = [];
  lines.push('# Rezultatele testului de încărcare', '');
  lines.push(`Generat de \`node loadtest/run.js\` la ${results.date}.`, '');
  lines.push('## Mediul', '');
  lines.push(
    `- Procesor: ${env.cpu}, ${env.cores} fire de execuție; memorie: ${env.memoryGb} GB`,
    `- Sistem: ${env.os}; Node ${env.node}; SQLite ${env.sqlite}; ${env.k6}`,
    `- Baza: ${env.database}; serverul pornit cu NODE_ENV=production`,
    `- Încălzire ${cfg.warmup} (nu se numără), măsurare ${cfg.duration} pe nivel; timp de gândire mediu ${cfg.think} s`,
    '',
  );

  lines.push('## Mixul pe niveluri', '');
  lines.push(
    '| Nivel | Cereri/s | Erori | Listare p50 / p95 / p99 (ms) | Agregare p50 / p95 / p99 (ms) | Scriere p50 / p95 / p99 (ms) | Obiective |',
    '|---|---|---|---|---|---|---|',
  );
  for (const level of results.levels) {
    const op = (name) => {
      const stats = level.ops[name];
      return `${fmt(stats.p50)} / ${fmt(stats.p95)} / ${fmt(stats.p99)}`;
    };
    lines.push(
      `| ${level.name} | ${level.rps} | ${percent(level.errorRate)} | ${op('list')} | ${op('aggregate')} | ${op('write')} | ${yes(level.thresholdsPassed)} |`,
    );
  }
  lines.push('');
  lines.push('Cereri pe tip și erori pe cod:', '');
  lines.push('| Nivel | Listări | Agregări | Scrieri | Erori pe cod |', '|---|---|---|---|---|');
  for (const level of results.levels) {
    const errors = Object.entries(level.errors)
      .map(([status, count]) => `${status}: ${count}`)
      .join(', ');
    lines.push(
      `| ${level.name} | ${level.ops.list.requests} | ${level.ops.aggregate.requests} | ${level.ops.write.requests} | ${errors || 'niciuna'} |`,
    );
  }
  lines.push('');

  lines.push('## Resursele procesului Node (în faza măsurată)', '');
  lines.push(
    '| Nivel | CPU mediu / p95 (% dintr-un nucleu) | RSS început → sfârșit (max), MB | Heap început → sfârșit, MB | Întârzierea buclei p99 / max (ms) |',
    '|---|---|---|---|---|',
  );
  for (const level of results.levels) {
    const r = level.resources;
    if (!r) continue;
    lines.push(
      `| ${level.name} | ${r.cpuAvgPercent} / ${r.cpuP95Percent} | ${r.rssStartMb} → ${r.rssEndMb} (${r.rssMaxMb}) | ${r.heapStartMb} → ${r.heapEndMb} | ${r.loopP99MaxMs} / ${r.loopMaxMs} |`,
    );
  }
  lines.push('');

  lines.push('## Scenarii suplimentare', '');
  for (const mode of ['error500', 'timeout']) {
    const s = results.scenarios[`rates-down-${mode}`];
    if (!s) continue;
    lines.push(
      `**Serviciul de cursuri căzut (${mode}), cache gol.** ${s.rates502} din ${s.ratesRequests} cereri de curs au primit 502. ` +
        `Durata unei cereri: p50 ${fmt(s.ratesDuration?.p50)} ms, max ${fmt(s.ratesDuration?.max)} ms (limita calculată: ${s.boundMs} ms). ` +
        `Listările de alături: p95 ${fmt(s.listBefore?.p95)} ms înainte, ${fmt(s.listDuring?.p95)} ms în timpul cererilor de curs; erori ${percent(s.listErrorRate)}.`,
      '',
    );
  }
  const burst = results.scenarios['rates-burst'];
  if (burst) {
    lines.push(
      `**Același curs cerut de ${burst.requests} utilizatori deodată, cache gol.** Apeluri către serviciul extern: ${burst.externalCalls}. ` +
        `Cereri eșuate: ${burst.failed}. Durata: p50 ${fmt(burst.duration?.p50)} ms, max ${fmt(burst.duration?.max)} ms.`,
      '',
    );
  }
  const clicks = results.scenarios['double-click'];
  if (clicks) {
    lines.push(
      `**Dublu-click pe tranziții.** ${clicks.requests} cereri \`submit\` pe ${clicks.analyses} analize: ${clicks.ok} reușite, ${clicks.conflict} cu 409, ${clicks.other} altele. ` +
        `Analize corecte după test (SUBMITTED, versiunea 2, un singur rând de istoric): ${clicks.consistentAnalyses} din ${clicks.analyses}.`,
      '',
    );
  }
  lines.push(
    `**Logul serverului.** Erori interne (500): ${results.serverLog.internalErrors}; mesaje SQLITE_BUSY: ${results.serverLog.sqliteBusy}.`,
    '',
  );

  lines.push('## Criteriile de acceptare (docs/capacity.md)', '');
  lines.push('| Criteriu | Îndeplinit | Dovadă |', '|---|---|---|');
  for (const [criterion, ok, evidence] of criteria(results)) {
    lines.push(`| ${criterion} | ${yes(ok)} | ${evidence} |`);
  }
  lines.push('');
  return `${lines.join('\n')}`;
}

// Verificările automate ale criteriilor. Pragurile de toleranță sunt scrise aici, la vedere.
function criteria(results) {
  const rows = [];
  const target = results.levels.find((level) => level.vus === 20 && level.think > 0);
  if (target) {
    rows.push([
      'La 20 de utilizatori: p95 < 500 ms la listare, < 1 s la agregare, erori < 1%',
      target.ops.list.p95 < 500 && target.ops.aggregate.p95 < 1000 && target.errorRate < 0.01,
      `listare ${target.ops.list.p95} ms, agregare ${target.ops.aggregate.p95} ms, erori ${percent(target.errorRate)}`,
    ]);
  }
  const stress = results.levels.find((level) => level.vus === 40 && level.think > 0);
  if (stress) {
    rows.push([
      'La 40 de utilizatori: degradare treptată, fără erori în lanț (erori < 1%)',
      stress.errorRate < 0.01,
      `erori ${percent(stress.errorRate)}, listare p95 ${stress.ops.list.p95} ms`,
    ]);
  }
  const { internalErrors, sqliteBusy } = results.serverLog;
  const mix500 = results.levels.reduce((sum, level) => sum + (level.errors['500'] ?? 0), 0);
  rows.push([
    'Nicio cerere nu primește 500 din cauza blocării bazei de date',
    internalErrors === 0 && sqliteBusy === 0,
    `mixul: ${mix500} erori 500; tot testul, cu scenariile: ${internalErrors} erori 500 și ${sqliteBusy} mesaje SQLITE_BUSY în logul serverului`,
  ]);
  // Memoria: RSS la sfârșitul fazei măsurate cel mult cu 10% + 10 MB peste început.
  const growing = results.levels.filter(
    (level) => level.resources && level.resources.rssEndMb > level.resources.rssStartMb * 1.1 + 10,
  );
  rows.push([
    'Memoria procesului nu crește pe durata testului',
    growing.length === 0,
    growing.length
      ? `crește la: ${growing.map((level) => level.name).join(', ')}`
      : 'RSS la sfârșit ≤ început + 10% + 10 MB, pe fiecare nivel',
  ]);
  for (const mode of ['error500', 'timeout']) {
    const s = results.scenarios[`rates-down-${mode}`];
    if (!s) continue;
    // Toleranță 5% peste limita calculată: costul propriu al cererii (rețea locală, SQL).
    const bounded = s.ratesDuration && s.ratesDuration.max <= s.boundMs * 1.05;
    // Listările „nu sunt afectate”: p95 cel mult dublu și cel mult +50 ms față de perioada fără cereri de curs.
    const unaffected =
      s.listBefore &&
      s.listDuring &&
      s.listDuring.p95 <= Math.max(2 * s.listBefore.p95, s.listBefore.p95 + 50);
    rows.push([
      `Serviciu de cursuri căzut (${mode}): 502 în timp limitat, listări neafectate`,
      Boolean(bounded && unaffected && s.rates502 === s.ratesRequests && s.listErrorRate === 0),
      `max ${fmt(s.ratesDuration?.max)} ms față de ${s.boundMs} ms (+5%); listare p95 ${fmt(s.listBefore?.p95)} → ${fmt(s.listDuring?.p95)} ms`,
    ]);
  }
  const clicks = results.scenarios['double-click'];
  if (clicks) {
    rows.push([
      'Dublu-click: exact o reușită pe analiză, restul 409, un singur rând de istoric',
      clicks.ok === clicks.analyses &&
        clicks.other === 0 &&
        clicks.consistentAnalyses === clicks.analyses,
      `${clicks.ok} reușite, ${clicks.conflict} cu 409, ${clicks.other} altele (500 sau fără răspuns în 60 s); ${clicks.consistentAnalyses}/${clicks.analyses} analize corecte în baza de date`,
    ]);
  }
  return rows;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
