import { describe, expect, it } from 'vitest';
import {
  parseIdParam,
  parsePositiveInteger,
  validateCreateBody,
  validateTransitionBody,
  validateUpdateBody,
} from '../../src/modules/analyses/analysisInput.js';
import { AppError } from '../../src/utils/AppError.js';

const CONFIG = { groupBy: 'month', metric: 'revenue', chartType: 'bar' };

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

describe('parsePositiveInteger', () => {
  it.each([1, 7, Number.MAX_SAFE_INTEGER])('acceptă %d', (value) => {
    expect(parsePositiveInteger(value, 'x')).toBe(value);
  });

  it.each([0, -1, 1.5, '3', NaN, Infinity, null, undefined, true, [], {}, 2 ** 60])(
    'respinge %j',
    (value) => {
      expect(invalidFields(() => parsePositiveInteger(value, 'version'))).toEqual(['version']);
    },
  );
});

describe('parseIdParam', () => {
  it.each([
    ['1', 1],
    ['42', 42],
    ['999999999999999', 999999999999999],
    [5, 5],
  ])('acceptă %j', (value, expected) => {
    expect(parseIdParam(value)).toBe(expected);
  });

  it.each(['0', '-1', '01', '1.5', '1e3', ' 1', '1 ', 'abc', '', '1000000000000000', 0, 1.5, null])(
    'respinge %j',
    (value) => {
      expect(invalidFields(() => parseIdParam(value))).toEqual(['id']);
    },
  );
});

describe('validateCreateBody', () => {
  it('acceptă un corp valid și îl normalizează', () => {
    const body = { name: '  Vânzări  ', datasetId: 3, config: CONFIG };

    expect(validateCreateBody(body)).toEqual({
      name: 'Vânzări',
      datasetId: 3,
      config: { ...CONFIG, filters: {} },
    });
  });

  it.each([undefined, null, 'text', 5, []])('respinge corpul %j', (body) => {
    expect(invalidFields(() => validateCreateBody(body))).toEqual(['body']);
  });

  it('respinge câmpurile lipsă', () => {
    expect(invalidFields(() => validateCreateBody({})).sort()).toEqual(
      ['config', 'datasetId', 'name'].sort(),
    );
  });

  it('respinge câmpurile necunoscute, de exemplu status sau ownerId', () => {
    const body = { name: 'A', datasetId: 1, config: CONFIG, status: 'PUBLISHED', ownerId: 9 };

    expect(invalidFields(() => validateCreateBody(body)).sort()).toEqual(['ownerId', 'status']);
  });

  it('adună erorile din toate câmpurile, inclusiv din config', () => {
    const body = { name: '', datasetId: '1', config: { ...CONFIG, groupBy: 'day' } };

    expect(invalidFields(() => validateCreateBody(body)).sort()).toEqual(
      ['config.groupBy', 'datasetId', 'name'].sort(),
    );
  });
});

describe('validateUpdateBody', () => {
  it('acceptă doar name, doar config sau amândouă', () => {
    expect(validateUpdateBody({ version: 1, name: 'Nou' })).toEqual({
      version: 1,
      name: 'Nou',
      config: undefined,
    });
    expect(validateUpdateBody({ version: 2, config: CONFIG }).config).toEqual({
      ...CONFIG,
      filters: {},
    });
    expect(validateUpdateBody({ version: 3, name: 'Nou', config: CONFIG })).toMatchObject({
      version: 3,
      name: 'Nou',
    });
  });

  it('cere version', () => {
    expect(invalidFields(() => validateUpdateBody({ name: 'Nou' }))).toEqual(['version']);
  });

  it('cere cel puțin unul dintre name și config', () => {
    expect(invalidFields(() => validateUpdateBody({ version: 1 }))).toEqual(['body']);
  });

  it('respinge câmpurile necunoscute și valorile invalide', () => {
    expect(
      invalidFields(() => validateUpdateBody({ version: 1, name: ' ', status: 'DRAFT' })).sort(),
    ).toEqual(['name', 'status']);
  });

  it('nu acceptă datasetId: setul de date nu se schimbă după creare', () => {
    expect(
      invalidFields(() => validateUpdateBody({ version: 1, name: 'A', datasetId: 2 })),
    ).toEqual(['datasetId']);
  });
});

describe('validateTransitionBody', () => {
  it('acceptă action, version și comment', () => {
    expect(validateTransitionBody({ action: 'reject', version: 2, comment: 'Nu' })).toEqual({
      action: 'reject',
      version: 2,
      comment: 'Nu',
    });
  });

  it('comment e opțional', () => {
    expect(validateTransitionBody({ action: 'submit', version: 1 }).comment).toBeUndefined();
  });

  it('cere version', () => {
    expect(invalidFields(() => validateTransitionBody({ action: 'submit' }))).toEqual(['version']);
  });

  it('respinge câmpurile necunoscute', () => {
    expect(
      invalidFields(() =>
        validateTransitionBody({ action: 'submit', version: 1, to: 'PUBLISHED' }),
      ),
    ).toEqual(['to']);
  });

  it('lasă mașina de stări să judece acțiunea (și lipsa ei)', () => {
    expect(validateTransitionBody({ version: 1 }).action).toBeUndefined();
  });
});
