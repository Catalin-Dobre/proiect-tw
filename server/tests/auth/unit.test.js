import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { requireRole } from '../../src/middleware/auth.js';
import {
  hashPassword,
  passwordByteLength,
  verifyAgainstDummy,
  verifyPassword,
} from '../../src/modules/auth/password.js';
import { readSession, signSession } from '../../src/modules/auth/token.js';
import { assertOwnerOrAdmin, isOwnerOrAdmin } from '../../src/utils/ownership.js';

// Teste de unitate: hash, token, verificarea rolului, verificarea proprietarului.

describe('parole', () => {
  it('nu păstrează parola în clar și o verifică', async () => {
    const hash = await hashPassword('parola-mea-1');

    expect(hash).not.toContain('parola-mea-1');
    expect(await verifyPassword('parola-mea-1', hash)).toBe(true);
    expect(await verifyPassword('parola-mea-2', hash)).toBe(false);
  });

  it('produce hash-uri diferite pentru aceeași parolă (sare aleatorie)', async () => {
    expect(await hashPassword('aceeasi-parola')).not.toBe(await hashPassword('aceeasi-parola'));
  });

  it('numără octeții UTF-8, nu caracterele', () => {
    expect(passwordByteLength('abc')).toBe(3);
    expect(passwordByteLength('ăîș')).toBe(6);
  });

  it('hash-ul fictiv nu acceptă nicio parolă obișnuită', async () => {
    expect(await verifyAgainstDummy('parola-mea-1')).toBe(false);
  });
});

describe('token de sesiune', () => {
  it('conține doar id-ul utilizatorului, fără rol', () => {
    const token = signSession(42);

    expect(readSession(token)).toBe(42);
    expect(jwt.decode(token)).not.toHaveProperty('role');
  });

  it('respinge un token expirat', () => {
    const expired = jwt.sign({ exp: Math.floor(Date.now() / 1000) - 10 }, env.jwtSecret, {
      subject: '42',
    });
    expect(readSession(expired)).toBeNull();
  });

  it('respinge un token semnat cu alt secret', () => {
    expect(
      readSession(jwt.sign({}, 'alt-secret-de-cel-putin-32-de-caractere!', { subject: '42' })),
    ).toBeNull();
  });

  it('respinge un token nesemnat (alg: none)', () => {
    expect(readSession(jwt.sign({}, null, { algorithm: 'none', subject: '42' }))).toBeNull();
  });

  it('respinge un token fără id valid sau lipsă', () => {
    expect(readSession(jwt.sign({}, env.jwtSecret, { subject: 'abc' }))).toBeNull();
    expect(readSession(jwt.sign({}, env.jwtSecret))).toBeNull();
    expect(readSession(undefined)).toBeNull();
    expect(readSession('nu-e-jwt')).toBeNull();
  });
});

describe('requireRole', () => {
  const run =
    (user, ...roles) =>
    () =>
      requireRole(...roles)({ user }, {}, () => {});

  it('lasă să treacă un rol permis', () => {
    expect(run({ id: 1, role: 'admin' }, 'admin')).not.toThrow();
    expect(run({ id: 1, role: 'analyst' }, 'analyst', 'admin')).not.toThrow();
  });

  it('respinge cu 403 un rol nepermis', () => {
    expect(run({ id: 1, role: 'analyst' }, 'admin')).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN', status: 403 }),
    );
  });

  it('respinge cu 401 dacă lipsește utilizatorul', () => {
    expect(run(undefined, 'admin')).toThrow(
      expect.objectContaining({ code: 'UNAUTHENTICATED', status: 401 }),
    );
  });
});

describe('verificarea proprietarului', () => {
  const ana = { id: 1, role: 'analyst' };
  const admin = { id: 9, role: 'admin' };

  it('permite proprietarului și adminului', () => {
    expect(isOwnerOrAdmin(ana, 1)).toBe(true);
    expect(isOwnerOrAdmin(admin, 1)).toBe(true);
    expect(() => assertOwnerOrAdmin(ana, 1)).not.toThrow();
  });

  it('respinge cu 403 pe altcineva', () => {
    expect(isOwnerOrAdmin(ana, 2)).toBe(false);
    expect(() => assertOwnerOrAdmin(ana, 2)).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN', status: 403 }),
    );
  });
});
