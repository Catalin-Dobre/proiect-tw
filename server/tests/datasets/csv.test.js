import { describe, expect, it } from 'vitest';
import { escapeText, formatCents, headerLine, rowLine } from '../../src/modules/datasets/csv.js';

describe('formatCents', () => {
  it.each([
    [0, '0.00'],
    [5, '0.05'],
    [99, '0.99'],
    [100, '1.00'],
    [14999, '149.99'],
    [123456789, '1234567.89'],
    [-250, '-2.50'],
  ])('%i -> %s', (cents, text) => {
    expect(formatCents(cents)).toBe(text);
  });
});

describe('escapeText', () => {
  it('lasă textul obișnuit neschimbat', () => {
    expect(escapeText('Bucuresti-Ilfov')).toBe('Bucuresti-Ilfov');
  });

  it.each(['=SUM(A1:A9)', '+40', '-5', '@cmd'])(
    'prefixează cu apostrof un text care începe ca o formulă (F4.4): %s',
    (value) => {
      expect(escapeText(value)).toBe(`'${value}`);
    },
  );

  it('pune ghilimele în jurul câmpurilor cu virgulă, ghilimele sau rând nou', () => {
    expect(escapeText('Cana, mare')).toBe('"Cana, mare"');
    expect(escapeText('Cana "mare"')).toBe('"Cana ""mare"""');
    expect(escapeText('linia 1\nlinia 2')).toBe('"linia 1\nlinia 2"');
  });

  it('aplică ambele reguli, mai întâi apostroful', () => {
    expect(escapeText('=HYPERLINK("x","y")')).toBe('"\'=HYPERLINK(""x"",""y"")"');
  });
});

describe('headerLine și rowLine', () => {
  const row = {
    id: 7,
    date: '2024-05-01',
    region: 'Vest',
    category: 'Casa',
    product: 'Cana',
    channel: 'online',
    quantity: 3,
    unitPriceCents: 1999,
  };

  it('fără conversie are coloanele de bază', () => {
    expect(headerLine(false)).toBe(
      'id,date,region,category,product,channel,quantity,unitPrice,total,currency\r\n',
    );
    expect(rowLine(row, 'EUR')).toBe('7,2024-05-01,Vest,Casa,Cana,online,3,19.99,59.97,EUR\r\n');
  });

  it('cu conversie păstrează sumele originale și adaugă suma convertită (F4.2)', () => {
    const conversion = {
      currency: 'RON',
      rate: 4.9765,
      date: '2026-12-18',
      convert: (cents) => Math.round(cents * 4.9765),
    };
    expect(headerLine(true)).toBe(
      'id,date,region,category,product,channel,quantity,unitPrice,total,currency,' +
        'convertedTotal,convertedCurrency,rate,rateDate\r\n',
    );
    // 5997 * 4.9765 = 29844.07 -> 29844 bani
    expect(rowLine(row, 'EUR', conversion)).toBe(
      '7,2024-05-01,Vest,Casa,Cana,online,3,19.99,59.97,EUR,298.44,RON,4.9765,2026-12-18\r\n',
    );
  });
});
