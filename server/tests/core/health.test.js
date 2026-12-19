import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { sequelize } from '../../src/config/database.js';

const app = createApp();

describe('GET /api/health', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('răspunde 200 când serverul și baza de date funcționează', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: 'ok', database: 'ok' } });
  });

  it('răspunde 500 în formatul comun când baza de date nu răspunde', async () => {
    vi.spyOn(sequelize, 'query').mockRejectedValueOnce(new Error('SQLITE_CANTOPEN'));

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Baza de date nu răspunde' },
    });
  });
});
