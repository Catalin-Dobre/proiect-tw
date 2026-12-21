import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SERVER_ROOT, loadEnv } from '../../src/config/env.js';

// Teste negative pentru configurație: serverul nu trebuie să pornească cu setări greșite,
// iar mesajul trebuie să spună ce variabilă e greșită.

const SECRET = 'x'.repeat(32);
const dev = (overrides = {}) =>
  loadEnv({ NODE_ENV: 'development', JWT_SECRET: SECRET, ...overrides });

describe('loadEnv: valori implicite', () => {
  it('folosește valorile implicite când variabilele lipsesc', () => {
    const env = loadEnv({ JWT_SECRET: SECRET });

    expect(env).toMatchObject({
      nodeEnv: 'development',
      isProduction: false,
      port: 3000,
      dbStorage: path.resolve(SERVER_ROOT, 'app.sqlite'),
      sessionHours: 8,
      bcryptRounds: 12,
      clientOrigin: 'http://localhost:5173',
    });
  });

  it('caută interfața construită în client/dist, lângă server/', () => {
    expect(dev().clientDist).toBe(path.resolve(SERVER_ROOT, '..', 'client', 'dist'));
    expect(dev({ CLIENT_DIST: '' }).clientDist).toBe(
      path.resolve(SERVER_ROOT, '..', 'client', 'dist'),
    );
  });

  it('acceptă alt folder pentru interfață, relativ la server/', () => {
    expect(dev({ CLIENT_DIST: 'public' }).clientDist).toBe(path.resolve(SERVER_ROOT, 'public'));
  });

  it('tratează o variabilă goală din .env (de ex. PORT=) ca nesetată', () => {
    const env = dev({ PORT: '', SESSION_HOURS: '  ', DB_STORAGE: '', CLIENT_ORIGIN: '' });

    expect(env.port).toBe(3000);
    expect(env.sessionHours).toBe(8);
    expect(env.dbStorage).toBe(path.resolve(SERVER_ROOT, 'app.sqlite'));
    expect(env.clientOrigin).toBe('http://localhost:5173');
  });

  it('citește valorile date', () => {
    const env = dev({
      NODE_ENV: 'production',
      PORT: '8080',
      DB_STORAGE: 'date/prod.sqlite',
      SESSION_HOURS: '2',
      BCRYPT_ROUNDS: '13',
      CLIENT_ORIGIN: 'https://analiza.example.com/',
    });

    expect(env).toMatchObject({
      isProduction: true,
      port: 8080,
      dbStorage: path.resolve(SERVER_ROOT, 'date/prod.sqlite'),
      sessionHours: 2,
      bcryptRounds: 13,
      clientOrigin: 'https://analiza.example.com',
    });
  });

  it('în teste folosește baza în memorie, secretul de test și costul bcrypt minim', () => {
    const env = loadEnv({ NODE_ENV: 'test', BCRYPT_ROUNDS: '14', DB_STORAGE: 'x.sqlite' });

    expect(env.dbStorage).toBe(':memory:');
    expect(env.jwtSecret.length).toBeGreaterThanOrEqual(32);
    expect(env.bcryptRounds).toBe(4);
  });

  it('întoarce un obiect care nu poate fi modificat', () => {
    expect(Object.isFrozen(dev())).toBe(true);
  });
});

describe('loadEnv: valori invalide', () => {
  it.each([
    ['NODE_ENV necunoscut', { NODE_ENV: 'staging' }, /NODE_ENV invalid/],
    ['PORT text', { PORT: 'abc' }, /PORT invalid/],
    ['PORT zero', { PORT: '0' }, /PORT invalid/],
    ['PORT prea mare', { PORT: '70000' }, /PORT invalid/],
    ['PORT cu zecimale', { PORT: '3000.5' }, /PORT invalid/],
    ['SESSION_HOURS zero', { SESSION_HOURS: '0' }, /SESSION_HOURS invalid/],
    ['SESSION_HOURS peste o săptămână', { SESSION_HOURS: '169' }, /SESSION_HOURS invalid/],
    ['BCRYPT_ROUNDS prea mic', { BCRYPT_ROUNDS: '8' }, /BCRYPT_ROUNDS invalid/],
    ['BCRYPT_ROUNDS prea mare', { BCRYPT_ROUNDS: '20' }, /BCRYPT_ROUNDS invalid/],
    ['JWT_SECRET lipsă', { JWT_SECRET: undefined }, /JWT_SECRET lipsește/],
    ['JWT_SECRET gol', { JWT_SECRET: '' }, /JWT_SECRET lipsește/],
    ['JWT_SECRET prea scurt', { JWT_SECRET: 'scurt' }, /sub 32 de caractere/],
    ['CLIENT_ORIGIN fără schemă', { CLIENT_ORIGIN: 'localhost:5173' }, /CLIENT_ORIGIN invalid/],
    [
      'CLIENT_ORIGIN cu cale',
      { CLIENT_ORIGIN: 'http://localhost:5173/app' },
      /CLIENT_ORIGIN invalid/,
    ],
    ['CLIENT_ORIGIN alt protocol', { CLIENT_ORIGIN: 'ftp://example.com' }, /CLIENT_ORIGIN invalid/],
    ['CLIENT_ORIGIN text', { CLIENT_ORIGIN: 'nu e adresa' }, /CLIENT_ORIGIN invalid/],
  ])('respinge %s', (_, overrides, message) => {
    expect(() => dev(overrides)).toThrow(message);
  });

  it('nu include secretul în mesajul de eroare', () => {
    expect(() => dev({ JWT_SECRET: 'secret-scurt' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('secret-scurt') }),
    );
  });
});
