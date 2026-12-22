// Benchmark-ul pachetului DBP (docs/packages/dbp.md, „Ce măsurăm la M2”).
//
//   node --expose-gc scripts/bench/dbp.js [--runs 30] [--warmup 5]
//
// 1. Creează o bază nouă, scripts/bench/bench.sqlite, cu migrările, dar fără indexuri.
// 2. O populează cu seed-ul fix (100.000 + 20.000 de rânduri).
// 3. Rulează Q1–Q10 prin serviciul aplicației: EXPLAIN QUERY PLAN, apoi p50 și p95.
// 4. Aplică migrarea cu indexurile din M2 și repetă pasul 3.
// 5. Aplică migrarea din M3, care le extinde cu toate coloanele, și repetă pasul 3.
//    Q7–Q10 sunt combinațiile lente găsite de testul de încărcare (docs/capacity.md).
// 6. Scrie rezultatele în scripts/bench/results/ (JSON și Markdown) și le afișează.
//
// Interogările sunt generate de codul aplicației (recordsQuery, aggregateQuery), deci planul
// analizat e exact cel al endpointurilor. Comparați doar rulări de pe același calculator.

import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const HERE = import.meta.dirname;
const SERVER_ROOT = path.resolve(HERE, '..', '..');
const DB_FILE = path.join(HERE, 'bench.sqlite');
const RESULTS_DIR = path.join(HERE, 'results');
const INDEX_MIGRATION_M2 = '20261219100200-add-records-indexes.js';
const INDEX_MIGRATION_M3 = '20261221120000-widen-records-indexes.js';

const { values: args } = parseArgs({
  options: {
    runs: { type: 'string', default: '30' },
    warmup: { type: 'string', default: '5' },
  },
});
// Măsurarea memoriei la export are nevoie de colectarea gunoiului la cerere (global.gc).
if (typeof global.gc !== 'function') {
  console.error('Rulați cu: node --expose-gc scripts/bench/dbp.js');
  process.exit(1);
}

const RUNS = Number(args.runs);
const WARMUP = Number(args.warmup);

// Configurația se citește la importul modulelor aplicației, deci se setează înainte.
// Benchmark-ul nu pornește serverul și nu semnează sesiuni; JWT_SECRET e cerut doar de
// validarea din env.js, așa că un secret local, de unică folosință, e suficient.
process.env.NODE_ENV = 'development';
process.env.DB_STORAGE = DB_FILE;
process.env.JWT_SECRET ??= `bench-${crypto.randomUUID()}-${crypto.randomUUID()}`;

await rm(DB_FILE, { force: true });

const { sequelize } = await import('../../src/config/database.js');
const { encodeCursor } = await import('../../src/modules/datasets/cursor.js');
const service = await import('../../src/modules/datasets/datasets.service.js');
const { seedDatasets } = await import('../../src/seed/datasets.js');

const query = (sql, replacements = []) => sequelize.query(sql, { replacements, type: 'SELECT' });

// ---------------------------------------------------------------------------------------------
// Pregătirea bazei

async function runMigrations(filter) {
  const dir = path.join(SERVER_ROOT, 'migrations');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.js') && filter(f)).sort();
  for (const file of files) {
    const migration = await import(pathToFileURL(path.join(dir, file)).href);
    await migration.up(sequelize.getQueryInterface(), sequelize.constructor);
  }
  return files;
}

await runMigrations((file) => file !== INDEX_MIGRATION_M2 && file !== INDEX_MIGRATION_M3);
await sequelize.query(
  "INSERT INTO users (email, passwordHash, role) VALUES ('bench@example.com', 'x', 'admin')",
);
const [{ id: ownerId }] = await query('SELECT id FROM users');

let started = performance.now();
const [main] = await seedDatasets(ownerId);
const seedMs = performance.now() - started;
console.log(`Seed: ${main.rowCount} + rândurile setului mic, ${Math.round(seedMs)} ms`);

// Q3: poziția după primele 90.000 de rânduri, în ordinea implicită (-date). OFFSET se folosește
// doar aici, o singură dată, ca să găsim cursorul; aplicația nu are paginare cu offset.
const [far] = await query(
  'SELECT date, id FROM records WHERE datasetId = ? ORDER BY date DESC, id DESC LIMIT 1 OFFSET 89999',
  [main.id],
);
const farCursor = encodeCursor({ sort: '-date', value: far.date, id: far.id, filters: {} });

// ---------------------------------------------------------------------------------------------
// Interogările urmărite

const LIMIT = 50;
const Q2_FILTERS = { region: 'Vest', dateFrom: '2024-01-01', dateTo: '2024-06-30' };
const Q7_FILTERS = { product: 'Laptop' };
const Q8_FILTERS = { channel: 'online' };
const Q10_FILTERS = { region: 'Vest' };

const QUERIES = [
  {
    id: 'Q1',
    name: 'Prima pagină, sortată după dată',
    run: () => service.listRecords(main.id, { filters: {}, sort: '-date', limit: LIMIT }),
    sql: () => service.recordsQuery(main.id, {}, '-date', null, LIMIT + 1),
  },
  {
    id: 'Q2',
    name: 'Regiune + perioadă, sortată după dată',
    run: () => service.listRecords(main.id, { filters: Q2_FILTERS, sort: '-date', limit: LIMIT }),
    sql: () => service.recordsQuery(main.id, Q2_FILTERS, '-date', null, LIMIT + 1),
  },
  {
    id: 'Q3',
    name: 'Pagină după 90.000 de rânduri (cursor)',
    run: () =>
      service.listRecords(main.id, { filters: {}, sort: '-date', limit: LIMIT, cursor: farCursor }),
    sql: () =>
      service.recordsQuery(main.id, {}, '-date', { value: far.date, id: far.id }, LIMIT + 1),
  },
  {
    id: 'Q4',
    name: 'Sortare după cantitate',
    run: () => service.listRecords(main.id, { filters: {}, sort: '-quantity', limit: LIMIT }),
    sql: () => service.recordsQuery(main.id, {}, '-quantity', null, LIMIT + 1),
  },
  {
    id: 'Q5',
    name: 'Valoarea vânzărilor pe lună',
    run: () => service.aggregate(main.id, { filters: {}, groupBy: 'month', metric: 'revenue' }),
    sql: () => service.aggregateQuery(main.id, {}, 'month', 'revenue'),
  },
  {
    id: 'Q6',
    name: 'Valoarea vânzărilor pe regiune',
    run: () => service.aggregate(main.id, { filters: {}, groupBy: 'region', metric: 'revenue' }),
    sql: () => service.aggregateQuery(main.id, {}, 'region', 'revenue'),
  },
  // Q7–Q10: filtre sau grupări pe coloane care lipseau din indexurile M2.
  {
    id: 'Q7',
    name: 'Filtru pe produs, sortare după cantitate',
    run: () =>
      service.listRecords(main.id, { filters: Q7_FILTERS, sort: 'quantity', limit: LIMIT }),
    sql: () => service.recordsQuery(main.id, Q7_FILTERS, 'quantity', null, LIMIT + 1),
  },
  {
    id: 'Q8',
    name: 'Filtru pe canal, sortare după preț',
    run: () =>
      service.listRecords(main.id, { filters: Q8_FILTERS, sort: '-unitPriceCents', limit: LIMIT }),
    sql: () => service.recordsQuery(main.id, Q8_FILTERS, '-unitPriceCents', null, LIMIT + 1),
  },
  {
    id: 'Q9',
    name: 'Vânzările unui produs, pe regiune',
    run: () =>
      service.aggregate(main.id, { filters: Q7_FILTERS, groupBy: 'region', metric: 'revenue' }),
    sql: () => service.aggregateQuery(main.id, Q7_FILTERS, 'region', 'revenue'),
  },
  {
    id: 'Q10',
    name: 'Vânzările unei regiuni, pe categorie',
    run: () =>
      service.aggregate(main.id, { filters: Q10_FILTERS, groupBy: 'category', metric: 'revenue' }),
    sql: () => service.aggregateQuery(main.id, Q10_FILTERS, 'category', 'revenue'),
  },
];

// Percentila prin metoda rangului cel mai apropiat, pe valorile sortate.
const percentile = (sorted, p) => sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
const round = (ms) => Math.round(ms * 100) / 100;

async function measure(phase) {
  const result = {};
  for (const q of QUERIES) {
    const { sql, values } = q.sql();
    const plan = (await query(`EXPLAIN QUERY PLAN ${sql}`, values)).map((row) => row.detail);

    for (let i = 0; i < WARMUP; i += 1) await q.run();
    const times = [];
    for (let i = 0; i < RUNS; i += 1) {
      started = performance.now();
      await q.run();
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    result[q.id] = { plan, p50: round(percentile(times, 50)), p95: round(percentile(times, 95)) };
    console.log(`[${phase}] ${q.id}: p50 ${result[q.id].p50} ms, p95 ${result[q.id].p95} ms`);
  }
  return result;
}

const fileSize = async () => (await stat(DB_FILE)).size;

// ---------------------------------------------------------------------------------------------
// Măsurătorile

const before = await measure('fără indexuri');
const sizeBefore = await fileSize();

started = performance.now();
await runMigrations((file) => file === INDEX_MIGRATION_M2);
const indexMsM2 = performance.now() - started;

const m2 = await measure('indexuri M2');
const sizeM2 = await fileSize();

started = performance.now();
await runMigrations((file) => file === INDEX_MIGRATION_M3);
const indexMs = performance.now() - started;
// VACUUM eliberează paginile indexurilor vechi, ca dimensiunea să fie a bazei finale.
await sequelize.query('VACUUM');

const after = await measure('indexuri M3');
const sizeAfter = await fileSize();

// Exportul: același drum ca endpointul (citire în loturi + formatare CSV), cu rezultatul
// aruncat. Se măsoară memoria *reținută*: după fiecare lot se forțează colectarea gunoiului,
// deci rămâne doar ce ține codul în viață. La streaming, asta e cel mult un lot; dacă
// exportul ar aduna rândurile, ar crește cu numărul lor. Fără colectare forțată, gunoiul
// încă necolectat ar ascunde diferența (prima variantă a acestui script avea problema asta).
const { rowLine } = await import('../../src/modules/datasets/csv.js');
async function exportMemory(datasetId) {
  global.gc();
  const baseline = process.memoryUsage().heapUsed;
  let peak = baseline;
  let rows = 0;
  let bytes = 0;
  let elapsed = 0;
  let t = performance.now();
  for await (const batch of service.iterateRecords(datasetId, { filters: {}, sort: '-date' })) {
    bytes += batch.map((row) => rowLine(row, 'RON')).join('').length;
    rows += batch.length;
    elapsed += performance.now() - t;
    // Lotul curent e încă referit aici, deci intră în măsurătoare, cum e și în endpoint.
    global.gc();
    peak = Math.max(peak, process.memoryUsage().heapUsed);
    t = performance.now();
  }
  return {
    rows,
    mb: round(bytes / 2 ** 20),
    // Fără timpul colectărilor forțate, care nu există în endpoint.
    ms: Math.round(elapsed),
    retainedMb: round((peak - baseline) / 2 ** 20),
  };
}
const [small] = await query('SELECT id FROM datasets WHERE id <> ?', [main.id]);
const exportSmall = await exportMemory(small.id);
const exportLarge = await exportMemory(main.id);
console.log(`Export: ${JSON.stringify({ small: exportSmall, large: exportLarge })}`);

const [{ version: sqliteVersion }] = await query('SELECT sqlite_version() AS version');
const cpus = os.cpus();
const environment = {
  date: new Date().toISOString(),
  cpu: `${cpus[0]?.model.trim()} (${cpus.length} fire)`,
  memory: `${Math.round(os.totalmem() / 2 ** 30)} GB`,
  os: `${os.type()} ${os.release()} ${os.arch()}`,
  node: process.version,
  sqlite: sqliteVersion,
  runs: RUNS,
  warmup: WARMUP,
};

// Criteriile de acceptare din dbp.md, verificate automat.
const usesIndex = (plan) => plan.some((line) => /USING (COVERING )?INDEX/.test(line));
const tempSort = (plan) => plan.some((line) => line.includes('USE TEMP B-TREE FOR ORDER BY'));
const covering = (plan) => plan.some((line) => line.includes('USING COVERING INDEX'));

const criteria = [
  ...['Q1', 'Q2', 'Q3'].map((id) => ({
    text: `${id} folosește un index și nu sortează într-un B-tree temporar`,
    ok: usesIndex(after[id].plan) && !tempSort(after[id].plan),
  })),
  ...['Q5', 'Q6'].map((id) => ({
    text: `${id} folosește un index acoperitor și nu e mai lentă decât fără indexuri (p50)`,
    ok: covering(after[id].plan) && after[id].p50 <= before[id].p50,
  })),
  // Q7–Q10: fără citiri din tabel (orice acces la records e prin index acoperitor) și cel mult
  // 50 ms la p95. Cu indexurile M2, durau 450–560 ms în testul de încărcare.
  ...['Q7', 'Q8', 'Q9', 'Q10'].map((id) => ({
    text: `${id} citește doar din index acoperitor și are p95 sub 50 ms`,
    ok:
      after[id].plan
        .filter((line) => /^(SEARCH|SCAN) records/.test(line))
        .every((line) => line.includes('USING COVERING INDEX')) && after[id].p95 < 50,
  })),
  {
    // Setul principal are de 5 ori mai multe rânduri. Dacă exportul le-ar aduna, ar reține
    // de ~5 ori mai multă memorie; la streaming, ambele rețin cam un lot. Toleranța de 2 MB
    // acoperă zgomotul măsurătorii.
    text:
      `Exportul a ${exportLarge.rows.toLocaleString('ro-RO')} de rânduri nu crește memoria ` +
      `proporțional (${String(exportSmall.retainedMb).replace('.', ',')} MB la ${exportSmall.rows.toLocaleString('ro-RO')} ` +
      `de rânduri, ${String(exportLarge.retainedMb).replace('.', ',')} MB la ${exportLarge.rows.toLocaleString('ro-RO')})`,
    ok: exportLarge.retainedMb <= exportSmall.retainedMb + 2,
  },
];

const results = {
  environment,
  seed: { rows: main.rowCount, ms: Math.round(seedMs) },
  index: { m2Ms: Math.round(indexMsM2), ms: Math.round(indexMs) },
  size: { before: sizeBefore, m2: sizeM2, after: sizeAfter },
  export: { small: exportSmall, large: exportLarge },
  queries: QUERIES.map((q) => ({
    id: q.id,
    name: q.name,
    before: before[q.id],
    m2: m2[q.id],
    after: after[q.id],
  })),
  criteria,
};

// ---------------------------------------------------------------------------------------------
// Raportul

const comma = (value) => String(value).replace('.', ',');
const mb = (bytes) => `${comma((bytes / 2 ** 20).toFixed(1))} MB`;
const ms = (value) => `${String(value).replace('.', ',')} ms`;
const speedup = (a, b) => (b > 0 ? `${(a / b).toFixed(1).replace('.', ',')}×` : '—');

const md = [
  `# Benchmark DBP — ${environment.date.slice(0, 10)}`,
  '',
  'Generat de `node --expose-gc scripts/bench/dbp.js`. Nu se editează de mână.',
  '',
  '## Mediul',
  '',
  '| | |',
  '|---|---|',
  `| Procesor | ${environment.cpu} |`,
  `| Memorie | ${environment.memory} |`,
  `| Sistem de operare | ${environment.os} |`,
  `| Node.js | ${environment.node} |`,
  `| SQLite | ${environment.sqlite} |`,
  `| Rulări | ${WARMUP} de încălzire + ${RUNS} măsurate, pentru fiecare interogare |`,
  '',
  '## Timpi (p50 / p95)',
  '',
  '| Interogare | Fără indexuri | Indexuri M2 | Indexuri M3 | M3 față de fără / față de M2 (p50) |',
  '|---|---:|---:|---:|---:|',
  ...results.queries.map(
    (q) =>
      `| ${q.id} ${q.name} | ${ms(q.before.p50)} / ${ms(q.before.p95)} | ` +
      `${ms(q.m2.p50)} / ${ms(q.m2.p95)} | ` +
      `${ms(q.after.p50)} / ${ms(q.after.p95)} | ` +
      `${speedup(q.before.p50, q.after.p50)} / ${speedup(q.m2.p50, q.after.p50)} |`,
  ),
  '',
  '| | Fără indexuri | Indexuri M2 | Indexuri M3 |',
  '|---|---:|---:|---:|',
  `| Dimensiunea bazei | ${mb(sizeBefore)} | ${mb(sizeM2)} | ${mb(sizeAfter)} |`,
  `| Seed (${main.rowCount.toLocaleString('ro-RO')} + set mic) | ${Math.round(seedMs)} ms | — | — |`,
  `| Crearea indexurilor | — | ${Math.round(indexMsM2)} ms | ${Math.round(indexMs)} ms |`,
  '',
  '## Exportul CSV (citire în loturi + formatare, cu indexurile M3)',
  '',
  '| Set | Rânduri | CSV | Durată | Memorie reținută (maxim) |',
  '|---|---:|---:|---:|---:|',
  ...[
    ['mic', exportSmall],
    ['principal', exportLarge],
  ].map(
    ([label, e]) =>
      `| ${label} | ${e.rows.toLocaleString('ro-RO')} | ${comma(e.mb)} MB | ${e.ms} ms | ${comma(e.retainedMb)} MB |`,
  ),
  '',
  '## Planurile de execuție (`EXPLAIN QUERY PLAN`)',
  '',
  ...results.queries.flatMap((q) => [
    `**${q.id} ${q.name}**`,
    '',
    '```text',
    `fără indexuri: ${q.before.plan.join(' | ')}`,
    `indexuri M2:   ${q.m2.plan.join(' | ')}`,
    `indexuri M3:   ${q.after.plan.join(' | ')}`,
    '```',
    '',
  ]),
  '## Criterii de acceptare',
  '',
  ...criteria.map((c) => `- ${c.ok ? '✅' : '❌'} ${c.text}`),
  '',
].join('\n');

await mkdir(RESULTS_DIR, { recursive: true });
// Formatate cu Prettier (deja în proiect) și cu setările proiectului, ca
// `npm run format:check` să treacă și după o rulare nouă.
const prettier = await import('prettier');
async function writeFormatted(name, text) {
  const filepath = path.join(RESULTS_DIR, name);
  const options = (await prettier.resolveConfig(filepath)) ?? {};
  await writeFile(filepath, await prettier.format(text, { ...options, filepath }));
}
await writeFormatted('dbp-latest.json', JSON.stringify(results));
await writeFormatted('dbp-latest.md', md);

console.log(`\n${md}`);
console.log(`Rezultate scrise în ${path.relative(SERVER_ROOT, RESULTS_DIR)}/`);

await sequelize.close();
process.exitCode = criteria.every((c) => c.ok) ? 0 : 1;
