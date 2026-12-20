import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/config/database.js';
import { Dataset, Record } from '../../src/modules/datasets/dataset.model.js';
import { createRateSimulator } from '../../src/modules/integrations/rateSimulator.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { migrateDown, migrateUp } from '../helpers/database.js';

// Cursurile prin aplicația reală: ruta montată în app.js, autentificare cu cookie, cache în
// tabela exchange_rates și simulatorul local în loc de internet.

let app;
let agent;
let server;
let simulator;
let baseUrl;
const savedEnv = {};

const setEnv = (values) => {
  for (const [name, value] of Object.entries(values)) {
    if (!(name in savedEnv)) savedEnv[name] = process.env[name];
    process.env[name] = value;
  }
};

beforeAll(async () => {
  await migrateUp();
  app = createApp();
  simulator = createRateSimulator({ delayMs: 300, now: () => new Date('2026-06-15T10:00:00Z') });
  await new Promise((resolve) => {
    server = simulator.app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await migrateDown();
});

beforeEach(async () => {
  await sequelize.query('DELETE FROM exchange_rates');
  await Record.destroy({ where: {} });
  await Dataset.destroy({ where: {} });
  await sequelize.query('DELETE FROM users');
  agent = await loginAs(app, await createUser('ana@example.com'));
  setEnv({
    RATES_API_URL: baseUrl,
    RATES_TIMEOUT_MS: '150',
    RATES_RETRIES: '1',
    RATES_RETRY_DELAY_MS: '0',
  });
  simulator.state.mode = 'ok';
});

afterEach(() => {
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe('GET /api/rates prin aplicație', () => {
  it('fără sesiune: 401', async () => {
    const res = await request(app).get('/api/rates?base=EUR&quote=RON');

    expect(res.status).toBe(401);
  });

  it('prima cerere vine de la serviciu, a doua din cache', async () => {
    const first = await agent.get('/api/rates?base=EUR&quote=RON&date=2026-03-14');
    const second = await agent.get('/api/rates?base=EUR&quote=RON&date=2026-03-14');

    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({
      base: 'EUR',
      quote: 'RON',
      date: '2026-03-14',
      source: 'live',
    });
    expect(second.body.data).toMatchObject({ rate: first.body.data.rate, source: 'cache' });
    const calls = (await (await fetch(`${baseUrl}/__calls`)).json()).calls;
    expect(calls).toBeGreaterThanOrEqual(1);
  });

  it('serviciul căzut și cache gol: 502 în formatul comun', async () => {
    simulator.state.mode = 'error500';

    const res = await agent.get('/api/rates?base=EUR&quote=RON&date=2026-03-14');

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('EXTERNAL_SERVICE_ERROR');
  });

  it('serviciul căzut, dar cu un curs mai vechi în cache: 200 stale-cache', async () => {
    await agent.get('/api/rates?base=EUR&quote=RON&date=2026-03-10');
    simulator.state.mode = 'error500';

    const res = await agent.get('/api/rates?base=EUR&quote=RON&date=2026-03-14');

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ date: '2026-03-10', source: 'stale-cache' });
  });

  it('timeout la serviciu: 502, fără să blocheze aplicația', async () => {
    simulator.state.mode = 'timeout';
    const started = Date.now();

    const res = await agent.get('/api/rates?base=EUR&quote=RON&date=2026-03-14');

    expect(res.status).toBe(502);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('exportul în altă monedă, prin serviciul real de cursuri', () => {
  const seedRows = async () => {
    const [admin] = await sequelize.query('SELECT id FROM users LIMIT 1', { type: 'SELECT' });
    const dataset = await Dataset.create({ name: 'Export', currency: 'EUR', createdBy: admin.id });
    await Record.create({
      datasetId: dataset.id,
      date: '2026-03-01',
      region: 'Nord',
      category: 'A',
      product: 'p1',
      channel: 'online',
      quantity: 2,
      unitPriceCents: 1000,
    });
    return dataset;
  };

  it('convertește totalul cu cursul de la serviciu și îl rotunjește la subunitate', async () => {
    const dataset = await seedRows();

    const res = await agent
      .get(`/api/datasets/${dataset.id}/export.csv`)
      .query({ currency: 'RON' });
    const line = res.text.split('\r\n').filter(Boolean)[1].split(',');

    expect(res.status).toBe(200);
    const rate = Number(line[line.length - 2]);
    expect(rate).toBeGreaterThan(4);
    // Fișierul scrie sumele în unități (nu în subunități): 2000 de subunități = 20,00.
    expect(Number(line[line.length - 4])).toBe(Math.round(2000 * rate) / 100);
  });

  it('serviciul căzut și cache gol: 502, nu un fișier cu sume greșite', async () => {
    const dataset = await seedRows();
    simulator.state.mode = 'error500';

    const res = await agent
      .get(`/api/datasets/${dataset.id}/export.csv`)
      .query({ currency: 'RON' });

    expect(res.status).toBe(502);
  });
});
