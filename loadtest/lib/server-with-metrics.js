// Pornește serverul aplicației (server/src/server.js) neschimbat și măsoară, o dată pe secundă,
// resursele procesului: CPU, memorie și întârzierea buclei de evenimente.
// Întârzierea buclei arată cât timp a stat o cerere la coadă pentru că procesul era ocupat
// (de exemplu cu o interogare SQLite sincronă), deci e indicatorul pentru „blocajul probabil”.
//
// Pornit de run.js cu child_process.fork; comunică prin IPC:
//   run.js -> { type: 'stats', from, to }   primește rezumatul eșantioanelor din interval
//   run.js -> { type: 'env' }               primește versiunea SQLite
import { monitorEventLoopDelay } from 'node:perf_hooks';

const SAMPLE_MS = 1000;
const samples = [];
const loopDelay = monitorEventLoopDelay({ resolution: 10 });
loopDelay.enable();

let lastCpu = process.cpuUsage();
let lastTime = process.hrtime.bigint();

setInterval(() => {
  const now = process.hrtime.bigint();
  const cpu = process.cpuUsage(lastCpu);
  const elapsedUs = Number(now - lastTime) / 1000;
  const memory = process.memoryUsage();
  samples.push({
    at: Date.now(),
    // Procent dintr-un nucleu: 100% = un nucleu ocupat tot timpul.
    cpuPercent: ((cpu.user + cpu.system) / elapsedUs) * 100,
    rssMb: memory.rss / 1024 / 1024,
    heapMb: memory.heapUsed / 1024 / 1024,
    loopP99Ms: loopDelay.percentile(99) / 1e6,
    loopMaxMs: loopDelay.max / 1e6,
  });
  loopDelay.reset();
  lastCpu = process.cpuUsage();
  lastTime = now;
}, SAMPLE_MS).unref();

const round = (value) => Math.round(value * 10) / 10;

function summarize(from, to) {
  const inRange = samples.filter((sample) => sample.at >= from && sample.at <= to);
  if (inRange.length === 0) return null;
  const values = (key) => inRange.map((sample) => sample[key]);
  const avg = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
  const percentile = (list, p) => {
    const sorted = [...list].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
  };
  return {
    samples: inRange.length,
    cpuAvgPercent: round(avg(values('cpuPercent'))),
    cpuP95Percent: round(percentile(values('cpuPercent'), 95)),
    rssStartMb: round(inRange[0].rssMb),
    rssEndMb: round(inRange.at(-1).rssMb),
    rssMaxMb: round(Math.max(...values('rssMb'))),
    heapStartMb: round(inRange[0].heapMb),
    heapEndMb: round(inRange.at(-1).heapMb),
    loopP99MaxMs: round(Math.max(...values('loopP99Ms'))),
    loopMaxMs: round(Math.max(...values('loopMaxMs'))),
  };
}

const { sequelize } = await import('../../server/src/config/database.js');

process.on('message', async (message) => {
  if (message?.type === 'stats') {
    process.send({ type: 'stats', id: message.id, stats: summarize(message.from, message.to) });
  } else if (message?.type === 'env') {
    const [[row]] = await sequelize.query('SELECT sqlite_version() AS version');
    process.send({ type: 'env', id: message.id, sqlite: row.version });
  }
});

await import('../../server/src/server.js');
