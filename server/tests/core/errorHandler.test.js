import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { errorHandler, notFound } from '../../src/middleware/errorHandler.js';
import { AppError, ERROR_CODES } from '../../src/utils/AppError.js';

// Aplicație minimă cu rute care aruncă erori, ca să verificăm formatul comun.
function appThatThrows(err) {
  const app = express();
  app.use(express.json());
  app.get('/boom', () => {
    throw err;
  });
  app.post('/echo', (req, res) => res.json({ data: req.body }));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

describe('AppError', () => {
  it('primește statusul corespunzător codului', () => {
    for (const [code, status] of Object.entries(ERROR_CODES)) {
      expect(new AppError(code, 'x').status).toBe(status);
    }
  });

  it('refuză un cod necunoscut', () => {
    expect(() => new AppError('NU_EXISTA', 'x')).toThrow(TypeError);
  });
});

describe('middleware-ul de erori', () => {
  it('răspunde 404 NOT_FOUND pentru o rută inexistentă', async () => {
    const res = await request(createApp()).get('/api/nu-exista');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Resursa nu există' } });
  });

  it('include details doar când există', async () => {
    const details = [{ field: 'limit', message: 'Maximum 100' }];
    const res = await request(
      appThatThrows(new AppError('VALIDATION_ERROR', 'Parametri invalizi', details)),
    ).get('/boom');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Parametri invalizi', details },
    });
  });

  it('nu include details când lista e goală', async () => {
    const res = await request(appThatThrows(new AppError('CONFLICT', 'Nume duplicat', []))).get(
      '/boom',
    );

    expect(res.status).toBe(409);
    expect(res.body.error).not.toHaveProperty('details');
  });

  it('ascunde detaliile unei erori neașteptate (500)', async () => {
    const res = await request(appThatThrows(new Error('parola=secret123'))).get('/boom');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Eroare internă a serverului' },
    });
    expect(JSON.stringify(res.body)).not.toContain('secret123');
  });

  it('răspunde 400 VALIDATION_ERROR la JSON invalid în corpul cererii', async () => {
    const res = await request(appThatThrows(new Error()))
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"email": ');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('răspunde 400 VALIDATION_ERROR când corpul cererii e prea mare', async () => {
    const res = await request(createApp())
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ text: 'a'.repeat(200 * 1024) }));

    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Corpul cererii este prea mare',
    });
  });
});
