import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

// Modul producție: Express servește interfața construită (client/dist) și rutele SPA.
// Testele folosesc un folder „dist” fals, creat aici, ca să nu depindă de un build real.

const INDEX_HTML = '<!doctype html><html><body><div id="root"></div></body></html>';
const ASSET_JS = 'console.log("aplicatia");';

let distDir;
let app;

beforeAll(() => {
  distDir = mkdtempSync(path.join(tmpdir(), 'proiect-tw-dist-'));
  mkdirSync(path.join(distDir, 'assets'));
  writeFileSync(path.join(distDir, 'index.html'), INDEX_HTML);
  writeFileSync(path.join(distDir, 'assets', 'index-abc123.js'), ASSET_JS);
  writeFileSync(path.join(distDir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  app = createApp({ clientDist: distDir });
});

afterAll(() => {
  rmSync(distDir, { recursive: true, force: true });
});

describe('modul producție: interfața', () => {
  it('servește index.html la rădăcină, fără cache', async () => {
    const res = await request(app).get('/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.text).toBe(INDEX_HTML);
  });

  it.each(['/datasets/1', '/admin/users', '/login', '/o/adresa/inexistenta'])(
    'trimite ruta SPA %s la index.html, ca rutarea s-o facă React',
    async (url) => {
      const res = await request(app).get(url);

      expect(res.status).toBe(200);
      expect(res.text).toBe(INDEX_HTML);
    },
  );

  it('păstrează parametrii din adresă (ex. filtre) tot pe index.html', async () => {
    const res = await request(app).get('/datasets/1?region=Nord&sort=-date');
    expect(res.status).toBe(200);
    expect(res.text).toBe(INDEX_HTML);
  });

  it('servește fișierele din assets cu cache lung (numele lor conțin hash)', async () => {
    const res = await request(app).get('/assets/index-abc123.js');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/javascript/);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(res.text).toBe(ASSET_JS);
  });

  it('servește celelalte fișiere din dist fără cache lung', async () => {
    const res = await request(app).get('/favicon.svg');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('un fișier lipsă primește 404, nu pagina aplicației', async () => {
    const res = await request(app).get('/assets/index-vechi.js');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Resursa nu există' } });
  });

  it('răspunde și la HEAD pentru o rută SPA', async () => {
    const res = await request(app).head('/admin/review');
    expect(res.status).toBe(200);
  });

  it('trimite index.html cu antetele de securitate (helmet)', async () => {
    const res = await request(app).get('/');

    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('modul producție: API-ul rămâne JSON', () => {
  it('rutele API funcționează ca înainte', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
  });

  it.each(['/api', '/api/nu-exista', '/api/nu/exista/deloc.json'])(
    'o rută API inexistentă (%s) primește 404 JSON, nu index.html',
    async (url) => {
      const res = await request(app).get(url);

      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toMatch(/application\/json/);
    },
  );

  it('o rută API protejată cere în continuare autentificare', async () => {
    const res = await request(app).get('/api/users');
    expect(res.status).toBe(401);
  });

  it('o cerere care nu e GET pe o adresă a interfeței primește 404 JSON', async () => {
    const res = await request(app).post('/datasets').send({});

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('fără interfață construită', () => {
  it('în afara producției serverul răspunde doar la /api (interfața o servește Vite)', async () => {
    const res = await request(createApp()).get('/');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('refuză să pornească dacă folderul nu are index.html și spune ce trebuie făcut', () => {
    const empty = mkdtempSync(path.join(tmpdir(), 'proiect-tw-gol-'));
    try {
      expect(() => createApp({ clientDist: empty })).toThrow(/npm run build/);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});
