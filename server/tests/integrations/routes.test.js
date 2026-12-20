import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sequelize } from '../../src/config/database.js';
import { errorHandler, notFound } from '../../src/middleware/errorHandler.js';
import { createRatesRouter } from '../../src/modules/integrations/rates.routes.js';
import { createSchema, dropSchema } from '../analyses/helpers/schema.js';

const config = { baseUrl: 'http://rates.test', timeoutMs: 100, retries: 0, retryDelayMs: 0 };
const now = () => new Date('2026-06-15T10:00:00Z');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

function buildApp(fetchFn, { authenticated = true } = {}) {
  const app = express();
  app.use((req, res, next) => {
    if (authenticated) req.user = { id: 1, role: 'analyst' };
    next();
  });
  app.use('/api/rates', createRatesRouter({ fetchFn, config, now }));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

beforeAll(createSchema);
afterAll(dropSchema);
beforeEach(() => sequelize.query('DELETE FROM exchange_rates'));

describe('GET /api/rates', () => {
  it('200 cu cursul în formatul { data }', async () => {
    const app = buildApp(vi.fn().mockImplementation(async () => json({ rate: 4.97 })));

    const res = await request(app).get('/api/rates?base=EUR&quote=RON&date=2026-03-14');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: { base: 'EUR', quote: 'RON', date: '2026-03-14', rate: 4.97, source: 'live' },
    });
  });

  it('data este opțională', async () => {
    const app = buildApp(vi.fn().mockImplementation(async () => json({ rate: 1.08 })));

    const res = await request(app).get('/api/rates?base=EUR&quote=USD');

    expect(res.status).toBe(200);
    expect(res.body.data.date).toBe('2026-06-15');
  });

  it('401 fără utilizator autentificat, fără apel extern', async () => {
    const fetchFn = vi.fn();
    const app = buildApp(fetchFn, { authenticated: false });

    const res = await request(app).get('/api/rates?base=EUR&quote=RON');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('400 la parametri lipsă sau invalizi, cu detalii', async () => {
    const app = buildApp(vi.fn());

    const res = await request(app).get('/api/rates?base=EUR');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].field).toBe('quote');
  });

  it('400 la parametri necunoscuți (nu se ignoră)', async () => {
    const app = buildApp(vi.fn());

    const res = await request(app).get('/api/rates?base=EUR&quote=RON&amount=100');

    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([{ field: 'amount', message: 'Parametru necunoscut' }]);
  });

  it('400 la parametru repetat (?base=EUR&base=RON)', async () => {
    const app = buildApp(vi.fn());

    const res = await request(app).get('/api/rates?base=EUR&base=RON&quote=USD');

    expect(res.status).toBe(400);
  });

  it('502 când serviciul e căzut și cache-ul e gol', async () => {
    const app = buildApp(vi.fn().mockImplementation(async () => json({}, 500)));

    const res = await request(app).get('/api/rates?base=EUR&quote=RON&date=2026-03-14');

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('EXTERNAL_SERVICE_ERROR');
  });

  it('200 cu source=stale-cache când serviciul e căzut dar există un curs mai vechi', async () => {
    await sequelize.query(
      "INSERT INTO exchange_rates (base, quote, date, rate) VALUES ('EUR','RON','2026-03-10',4.8)",
    );
    const app = buildApp(vi.fn().mockImplementation(async () => json({}, 500)));

    const res = await request(app).get('/api/rates?base=EUR&quote=RON&date=2026-03-14');

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ date: '2026-03-10', rate: 4.8, source: 'stale-cache' });
  });

  it('răspunsul de eroare nu dezvăluie adresa serviciului extern', async () => {
    const app = buildApp(
      vi.fn().mockRejectedValue(new TypeError('fetch failed http://rates.test')),
    );

    const res = await request(app).get('/api/rates?base=EUR&quote=RON&date=2026-03-14');

    expect(JSON.stringify(res.body)).not.toContain('rates.test');
  });
});
