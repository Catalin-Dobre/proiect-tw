import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor, fingerprint } from '../../src/modules/datasets/cursor.js';

const filters = { region: 'Vest', dateFrom: '2024-01-01' };
const raw = (payload) => Buffer.from(JSON.stringify(payload)).toString('base64url');

const expectInvalid = (fn, message) => {
  try {
    fn();
  } catch (error) {
    expect(error).toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
    expect(error.details[0]).toMatchObject({ field: 'cursor' });
    if (message) expect(error.details[0].message).toMatch(message);
    return;
  }
  throw new Error('Trebuia să arunce o eroare');
};

describe('fingerprint', () => {
  it('nu depinde de ordinea filtrelor', () => {
    expect(fingerprint({ a: '1', b: '2' })).toBe(fingerprint({ b: '2', a: '1' }));
  });

  it('diferă pentru filtre diferite', () => {
    expect(fingerprint({ region: 'Vest' })).not.toBe(fingerprint({ region: 'Centru' }));
    expect(fingerprint({})).not.toBe(fingerprint({ region: 'Vest' }));
  });
});

describe('encodeCursor și decodeCursor', () => {
  it('se decodează înapoi la aceeași poziție', () => {
    const cursor = encodeCursor({ sort: '-date', value: '2024-03-01', id: 42, filters });
    expect(decodeCursor(cursor, { sort: '-date', filters })).toEqual({
      value: '2024-03-01',
      id: 42,
    });

    const numeric = encodeCursor({ sort: 'quantity', value: 7, id: 3, filters: {} });
    expect(decodeCursor(numeric, { sort: 'quantity', filters: {} })).toEqual({ value: 7, id: 3 });
  });

  it('respinge un cursor creat pentru altă sortare sau alte filtre (F1.4)', () => {
    const cursor = encodeCursor({ sort: '-date', value: '2024-03-01', id: 42, filters });
    expectInvalid(() => decodeCursor(cursor, { sort: 'date', filters }), 'sortare');
    expectInvalid(
      () => decodeCursor(cursor, { sort: '-date', filters: { region: 'Vest' } }),
      'filtre',
    );
  });

  const f = fingerprint({});
  it.each([
    ['text care nu e base64 JSON', '-date', 'nu-e-cursor'],
    ['JSON null', '-date', raw(null)],
    ['JSON număr', '-date', raw(5)],
    ['id lipsă', '-date', raw({ s: '-date', v: '2024-01-01', f })],
    ['id negativ', '-date', raw({ s: '-date', v: '2024-01-01', i: -1, f })],
    ['id zecimal', '-date', raw({ s: '-date', v: '2024-01-01', i: 1.5, f })],
    ['dată greșită', '-date', raw({ s: '-date', v: "x' OR 1=1", i: 1, f })],
    ['valoare text la sortare numerică', 'quantity', raw({ s: 'quantity', v: '5', i: 1, f })],
  ])('respinge %s', (_label, sort, cursor) => {
    expectInvalid(() => decodeCursor(cursor, { sort, filters: {} }));
  });
});
