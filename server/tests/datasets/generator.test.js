import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  CHANNELS,
  REGIONS,
  createRandom,
  generateRecords,
  inBatches,
} from '../../src/seed/generator.js';

const take = (options) => [...generateRecords(options)];

describe('createRandom', () => {
  it('dă aceeași secvență pentru același seed', () => {
    const a = createRandom(42);
    const b = createRandom(42);
    for (let i = 0; i < 100; i += 1) {
      expect(a()).toBe(b());
    }
  });

  it('dă secvențe diferite pentru seed-uri diferite', () => {
    const a = createRandom(1);
    const b = createRandom(2);
    expect([a(), a(), a()]).not.toEqual([b(), b(), b()]);
  });

  it('întoarce valori în [0, 1)', () => {
    const random = createRandom(123);
    for (let i = 0; i < 10_000; i += 1) {
      const value = random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('generateRecords', () => {
  it('este reproductibil: același seed produce aceleași rânduri', () => {
    expect(take({ seed: 5, count: 500, datasetId: 1 })).toEqual(
      take({ seed: 5, count: 500, datasetId: 1 }),
    );
  });

  it('produce date diferite pentru seed-uri diferite', () => {
    expect(take({ seed: 5, count: 50, datasetId: 1 })).not.toEqual(
      take({ seed: 6, count: 50, datasetId: 1 }),
    );
  });

  it('produce exact count rânduri, inclusiv zero', () => {
    expect(take({ seed: 1, count: 1234, datasetId: 1 })).toHaveLength(1234);
    expect(take({ seed: 1, count: 0, datasetId: 1 })).toHaveLength(0);
  });

  it('respectă schema din architecture.md', () => {
    const rows = take({
      seed: 9,
      count: 5_000,
      datasetId: 3,
      startDate: '2024-01-01',
      endDate: '2024-12-31',
    });

    for (const row of rows) {
      expect(row.datasetId).toBe(3);
      expect(row.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(row.date >= '2024-01-01' && row.date <= '2024-12-31').toBe(true);
      expect(REGIONS).toContain(row.region);
      expect(CHANNELS).toContain(row.channel);

      const category = CATEGORIES[row.category];
      expect(category).toBeDefined();
      expect(category.products).toContain(row.product);

      expect(Number.isInteger(row.quantity)).toBe(true);
      expect(row.quantity).toBeGreaterThanOrEqual(1);
      expect(row.quantity).toBeLessThanOrEqual(10);

      expect(Number.isInteger(row.unitPriceCents)).toBe(true);
      expect(row.unitPriceCents).toBeGreaterThanOrEqual(category.minPriceCents);
      expect(row.unitPriceCents).toBeLessThanOrEqual(category.maxPriceCents);
    }
  });

  it('acoperă ambele capete ale intervalului de date', () => {
    const dates = take({
      seed: 3,
      count: 2_000,
      datasetId: 1,
      startDate: '2024-03-01',
      endDate: '2024-03-03',
    }).map((row) => row.date);
    expect(new Set(dates)).toEqual(new Set(['2024-03-01', '2024-03-02', '2024-03-03']));
  });

  it('nu produce rândurile în ordine cronologică', () => {
    const dates = take({ seed: 11, count: 100, datasetId: 1 }).map((row) => row.date);
    expect(dates).not.toEqual([...dates].sort());
  });

  it('respinge parametri invalizi', () => {
    expect(() => take({ seed: 1, count: -1, datasetId: 1 })).toThrow('count');
    expect(() => take({ seed: 1, count: 1.5, datasetId: 1 })).toThrow('count');
    expect(() => take({ seed: 1, count: 1, datasetId: 1, startDate: '2024/01/01' })).toThrow(
      'YYYY-MM-DD',
    );
    expect(() => take({ seed: 1, count: 1, datasetId: 1, endDate: '2025-02-30' })).toThrow(
      'inexistent',
    );
    expect(() =>
      take({ seed: 1, count: 1, datasetId: 1, startDate: '2025-01-02', endDate: '2025-01-01' }),
    ).toThrow('endDate');
  });
});

describe('inBatches', () => {
  it('împarte în loturi complete plus un rest', () => {
    const sizes = [
      ...inBatches(generateRecords({ seed: 1, count: 2_500, datasetId: 1 }), 1_000),
    ].map((batch) => batch.length);
    expect(sizes).toEqual([1_000, 1_000, 500]);
  });

  it('nu produce loturi pentru o sursă goală', () => {
    expect([...inBatches([], 10)]).toEqual([]);
  });

  it('respinge o mărime invalidă', () => {
    expect(() => [...inBatches([1], 0)]).toThrow('size');
  });
});
