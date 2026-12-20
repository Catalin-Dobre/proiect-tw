import { describe, expect, it } from 'vitest';
import {
  CHART_TYPES,
  FILTER_TEXT_MAX_LENGTH,
  GROUP_BY,
  METRICS,
  NAME_MAX_LENGTH,
  validateConfig,
  validateName,
} from '../../src/modules/analyses/analysisValidation.js';
import { AppError } from '../../src/utils/AppError.js';

const valid = () => ({ groupBy: 'month', metric: 'revenue', chartType: 'bar' });

// Aruncă o eroare dacă funcția nu aruncă nimic, ca testul să nu treacă din greșeală.
function catchError(fn) {
  try {
    fn();
  } catch (err) {
    return err;
  }
  throw new Error('Nu a fost aruncată nicio eroare');
}

// Verifică o eroare 400 și întoarce lista de câmpuri greșite.
function invalidFields(fn) {
  const err = catchError(fn);
  expect(err).toBeInstanceOf(AppError);
  expect(err.code).toBe('VALIDATION_ERROR');
  expect(err.status).toBe(400);
  return err.details.map((d) => d.field);
}

describe('validateConfig: configurații valide', () => {
  it('acceptă o configurație minimă și adaugă filtre goale', () => {
    expect(validateConfig(valid())).toEqual({ ...valid(), filters: {} });
  });

  it('acceptă toate filtrele din contract', () => {
    const filters = {
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
      region: 'Nord',
      category: 'Electronice',
      product: 'Căști',
      channel: 'online',
    };

    expect(validateConfig({ ...valid(), filters }).filters).toEqual(filters);
  });

  it.each(GROUP_BY)('acceptă groupBy=%s', (groupBy) => {
    expect(validateConfig({ ...valid(), groupBy }).groupBy).toBe(groupBy);
  });

  it.each(METRICS)('acceptă metric=%s', (metric) => {
    expect(validateConfig({ ...valid(), metric }).metric).toBe(metric);
  });

  it.each(CHART_TYPES)('acceptă chartType=%s', (chartType) => {
    expect(validateConfig({ ...valid(), chartType }).chartType).toBe(chartType);
  });

  it('acceptă dateFrom egal cu dateTo și an bisect', () => {
    const filters = { dateFrom: '2028-02-29', dateTo: '2028-02-29' };

    expect(validateConfig({ ...valid(), filters }).filters).toEqual(filters);
  });

  it('acceptă un filtru text de lungime maximă', () => {
    const region = 'a'.repeat(FILTER_TEXT_MAX_LENGTH);

    expect(validateConfig({ ...valid(), filters: { region } }).filters.region).toBe(region);
  });

  it('nu modifică obiectul primit', () => {
    const input = { ...valid(), filters: { region: 'Nord' } };
    const copy = structuredClone(input);

    validateConfig(input);

    expect(input).toEqual(copy);
  });
});

describe('validateConfig: configurații invalide (400)', () => {
  it.each([undefined, null, 'text', 42, [], true])('respinge configurația %j', (config) => {
    expect(invalidFields(() => validateConfig(config))).toEqual(['config']);
  });

  it.each([
    ['groupBy', 'day'],
    ['groupBy', 'MONTH'],
    ['groupBy', null],
    ['groupBy', 5],
    ['metric', 'profit'],
    ['metric', ''],
    ['chartType', 'radar'],
    ['chartType', ['bar']],
  ])('respinge %s=%j', (key, value) => {
    expect(invalidFields(() => validateConfig({ ...valid(), [key]: value }))).toEqual([
      `config.${key}`,
    ]);
  });

  it.each(['groupBy', 'metric', 'chartType'])('respinge lipsa câmpului %s', (key) => {
    const config = valid();
    delete config[key];

    expect(invalidFields(() => validateConfig(config))).toEqual([`config.${key}`]);
  });

  it('respinge câmpurile necunoscute, fără să le ignore', () => {
    expect(invalidFields(() => validateConfig({ ...valid(), status: 'PUBLISHED' }))).toEqual([
      'config.status',
    ]);
  });

  it.each([null, 'Nord', [], 7])('respinge filters=%j', (filters) => {
    expect(invalidFields(() => validateConfig({ ...valid(), filters }))).toEqual([
      'config.filters',
    ]);
  });

  it('respinge filtre necunoscute', () => {
    expect(invalidFields(() => validateConfig({ ...valid(), filters: { country: 'RO' } }))).toEqual(
      ['config.filters.country'],
    );
  });

  it.each([
    '2026-13-01',
    '2026-02-30',
    '2027-02-29',
    '01-01-2026',
    '2026-1-1',
    '2026-01-01T00:00',
    20260101,
    '',
  ])('respinge data %j', (dateFrom) => {
    expect(invalidFields(() => validateConfig({ ...valid(), filters: { dateFrom } }))).toEqual([
      'config.filters.dateFrom',
    ]);
  });

  it('respinge dateFrom după dateTo', () => {
    const filters = { dateFrom: '2026-06-02', dateTo: '2026-06-01' };

    expect(invalidFields(() => validateConfig({ ...valid(), filters }))).toEqual([
      'config.filters.dateFrom',
    ]);
  });

  it.each([
    ['region', ''],
    ['region', 5],
    ['category', null],
    ['product', 'a'.repeat(FILTER_TEXT_MAX_LENGTH + 1)],
    ['channel', 'internet'],
    ['channel', ''],
  ])('respinge filtrul %s=%j', (key, value) => {
    expect(invalidFields(() => validateConfig({ ...valid(), filters: { [key]: value } }))).toEqual([
      `config.filters.${key}`,
    ]);
  });

  it('adună toate erorile, nu doar prima', () => {
    const fields = invalidFields(() =>
      validateConfig({
        groupBy: 'day',
        metric: 'profit',
        extra: 1,
        filters: { channel: 'x', dateFrom: 'azi' },
      }),
    );

    expect(fields.sort()).toEqual(
      [
        'config.chartType',
        'config.extra',
        'config.filters.channel',
        'config.filters.dateFrom',
        'config.groupBy',
        'config.metric',
      ].sort(),
    );
  });

  it('nu tratează numele moștenite din Object ca pe câmpuri valide', () => {
    const config = JSON.parse('{"__proto__": {"x": 1}, "constructor": 1}');

    expect(invalidFields(() => validateConfig({ ...valid(), ...config }))).toContain(
      'config.constructor',
    );
  });
});

describe('validateName', () => {
  it('întoarce numele fără spații la capete', () => {
    expect(validateName('  Vânzări pe lună  ')).toBe('Vânzări pe lună');
  });

  it('acceptă un nume de lungime maximă', () => {
    const name = 'a'.repeat(NAME_MAX_LENGTH);

    expect(validateName(name)).toBe(name);
  });

  it.each([undefined, null, '', '   ', 42, {}, ['x'], 'a'.repeat(NAME_MAX_LENGTH + 1)])(
    'respinge numele %j',
    (name) => {
      expect(invalidFields(() => validateName(name))).toEqual(['name']);
    },
  );
});
