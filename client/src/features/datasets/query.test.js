import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client.js';
import {
  EMPTY_DATASET_FORM,
  cleanFilters,
  currentCursor,
  datasetBody,
  datasetFormErrors,
  datasetIdFromPath,
  errorMessage,
  exportFileName,
  fieldErrors,
  filterErrors,
  formatMetric,
  formatMoney,
  groupLabel,
  initialPager,
  pagerReducer,
  toSearch,
} from './query.js';

// Intl folosește spații speciale între cifre; le normalizăm ca testele să fie lizibile.
const plain = (text) => text.replace(/\s/g, ' ');

describe('toSearch', () => {
  it('nu trimite valorile goale, null sau undefined', () => {
    expect(toSearch({ region: 'Nord', product: '', channel: null, cursor: undefined })).toBe(
      '?region=Nord',
    );
  });

  it('întoarce șir gol când nu există parametri', () => {
    expect(toSearch({})).toBe('');
    expect(toSearch({ product: '   ' })).toBe('');
  });

  it('codifică valorile (diacritice, spații, caractere speciale)', () => {
    expect(toSearch({ category: 'Casă & grădină', limit: 50 })).toBe(
      '?category=Cas%C4%83+%26+gr%C4%83din%C4%83&limit=50',
    );
  });
});

describe('cleanFilters', () => {
  it('păstrează doar filtrele cunoscute și completate, fără spații la capete', () => {
    expect(
      cleanFilters({ dateFrom: '2026-01-01', region: '', product: '  Laptop ', other: 'x' }),
    ).toEqual({ dateFrom: '2026-01-01', product: 'Laptop' });
  });
});

describe('filterErrors', () => {
  it('respinge dateFrom după dateTo', () => {
    expect(filterErrors({ dateFrom: '2026-03-02', dateTo: '2026-03-01' })).toHaveProperty('dateTo');
  });

  it('acceptă aceeași zi și intervale deschise', () => {
    expect(filterErrors({ dateFrom: '2026-03-01', dateTo: '2026-03-01' })).toEqual({});
    expect(filterErrors({ dateFrom: '2026-03-01' })).toEqual({});
    expect(filterErrors({})).toEqual({});
  });
});

describe('pagerReducer (paginarea cu cursor)', () => {
  const loaded = (state, nextCursor) => pagerReducer(state, { type: 'loaded', nextCursor });

  it('pornește de la prima pagină, fără cursor', () => {
    expect(currentCursor(initialPager)).toBeNull();
    expect(initialPager.index).toBe(0);
  });

  it('„următoarea” folosește nextCursor din răspuns', () => {
    const state = pagerReducer(loaded(initialPager, 'c1'), { type: 'next' });
    expect(state.index).toBe(1);
    expect(currentCursor(state)).toBe('c1');
    expect(state.nextCursor).toBeNull();
  });

  it('„anterioara” revine la cursorul exact al paginii precedente', () => {
    let state = loaded(initialPager, 'c1');
    state = loaded(pagerReducer(state, { type: 'next' }), 'c2');
    state = pagerReducer(state, { type: 'next' });
    expect(currentCursor(state)).toBe('c2');

    state = pagerReducer(state, { type: 'prev' });
    expect(currentCursor(state)).toBe('c1');
    state = pagerReducer(state, { type: 'prev' });
    expect(currentCursor(state)).toBeNull();
  });

  it('după „anterioara”, „următoarea” merge din nou la aceeași pagină', () => {
    let state = loaded(initialPager, 'c1');
    state = pagerReducer(state, { type: 'next' });
    state = pagerReducer(state, { type: 'prev' });
    state = pagerReducer(loaded(state, 'c1'), { type: 'next' });
    expect(state.cursors).toEqual([null, 'c1']);
    expect(currentCursor(state)).toBe('c1');
  });

  it('nu trece de ultima pagină și nici înaintea primei', () => {
    const last = loaded(initialPager, null);
    expect(pagerReducer(last, { type: 'next' })).toBe(last);
    expect(pagerReducer(initialPager, { type: 'prev' })).toBe(initialPager);
  });

  it('„următoarea” nu e permisă cât pagina curentă încă se încarcă', () => {
    const state = pagerReducer(loaded(initialPager, 'c1'), { type: 'next' });
    expect(pagerReducer(state, { type: 'next' })).toBe(state);
  });

  it('reset revine la prima pagină (filtrele sau sortarea s-au schimbat)', () => {
    const state = pagerReducer(loaded(initialPager, 'c1'), { type: 'next' });
    expect(pagerReducer(state, { type: 'reset' })).toBe(initialPager);
  });

  it('ignoră acțiunile necunoscute', () => {
    expect(pagerReducer(initialPager, { type: 'altceva' })).toBe(initialPager);
  });
});

describe('formatare', () => {
  it('sumele în subunități se afișează în unități, cu moneda', () => {
    expect(plain(formatMoney(1499999, 'EUR'))).toBe('14.999,99 EUR');
    expect(plain(formatMoney(0, 'RON'))).toBe('0,00 RON');
    expect(formatMoney(null, 'EUR')).toBe('—');
  });

  it('metricile de bani folosesc moneda, celelalte sunt numere întregi', () => {
    expect(plain(formatMetric(12345, 'revenue', 'USD'))).toBe('123,45 USD');
    expect(plain(formatMetric(12345, 'avgRevenue', 'GBP'))).toBe('123,45 GBP');
    expect(plain(formatMetric(12345, 'count', null))).toBe('12.345');
    expect(plain(formatMetric(7, 'quantity', null))).toBe('7');
  });

  it('etichetele grupurilor', () => {
    expect(groupLabel(null, 'none')).toBe('Total');
    expect(groupLabel('store', 'channel')).toBe('Magazin');
    expect(groupLabel('online', 'channel')).toBe('Online');
    expect(groupLabel('2026-01', 'month')).toBe('2026-01');
  });
});

describe('datasetIdFromPath', () => {
  it('citește id-ul din /datasets/:id', () => {
    expect(datasetIdFromPath('/datasets/12')).toBe(12);
    expect(datasetIdFromPath('/datasets/12/')).toBe(12);
  });

  it('întoarce null pentru adrese invalide', () => {
    for (const path of ['/datasets', '/datasets/0', '/datasets/abc', '/datasets/1/x', '/x/1']) {
      expect(datasetIdFromPath(path)).toBeNull();
    }
    expect(datasetIdFromPath('/datasets/99999999999999999999')).toBeNull();
  });
});

describe('exportFileName', () => {
  it('adaugă moneda doar când e o conversie', () => {
    expect(exportFileName(3)).toBe('dataset-3.csv');
    expect(exportFileName(3, 'RON')).toBe('dataset-3-RON.csv');
  });
});

describe('errorMessage', () => {
  const apiError = (status, extra = {}) =>
    new ApiError({ status, code: 'X', message: 'Mesajul serverului', ...extra });

  it('are un mesaj clar pentru fiecare status', () => {
    expect(errorMessage(apiError(0))).toMatch(/Serverul nu răspunde/);
    expect(errorMessage(apiError(401))).toMatch(/Autentifică-te/);
    expect(errorMessage(apiError(403))).toMatch(/dreptul/);
    expect(errorMessage(apiError(404))).toMatch(/nu există/);
    expect(errorMessage(apiError(500))).toMatch(/neașteptată/);
  });

  it('502 la export explică problema cursului și ce se poate face', () => {
    expect(errorMessage(apiError(502), 'export')).toMatch(/cursuri valutare.*moneda setului/);
  });

  it('409 la ștergere spune că setul e folosit de o analiză', () => {
    expect(errorMessage(apiError(409), 'delete')).toMatch(/folosit de cel puțin o analiză/);
  });

  it('409 la salvare arată mesajul serverului (nume duplicat, monedă)', () => {
    expect(errorMessage(apiError(409), 'save')).toBe('Mesajul serverului');
    expect(errorMessage(apiError(409))).toBe('Mesajul serverului');
  });

  it('400 arată detaliile de validare', () => {
    const error = apiError(400, { details: [{ field: 'limit', message: 'Maximum 100' }] });
    expect(errorMessage(error)).toBe('Maximum 100');
    expect(errorMessage(apiError(400))).toBe('Mesajul serverului');
  });

  it('o eroare care nu vine de la server primește mesajul general', () => {
    expect(errorMessage(new TypeError('x'))).toMatch(/neașteptată/);
    expect(errorMessage(null)).toBe('');
  });
});

describe('fieldErrors', () => {
  it('pune primul mesaj al fiecărui câmp', () => {
    const error = {
      details: [
        { field: 'name', message: 'A' },
        { field: 'name', message: 'B' },
        { message: 'fără câmp' },
      ],
    };
    expect(fieldErrors(error)).toEqual({ name: 'A' });
    expect(fieldErrors(null)).toEqual({});
  });
});

describe('formularul de set de date', () => {
  const form = (values) => ({ ...EMPTY_DATASET_FORM, ...values });

  it('numele e obligatoriu, iar lungimile sunt cele de pe server', () => {
    expect(datasetFormErrors(form({ name: '  ' }))).toHaveProperty('name');
    expect(datasetFormErrors(form({ name: 'x'.repeat(201) }))).toHaveProperty('name');
    expect(datasetFormErrors(form({ name: 'A', description: 'x'.repeat(2001) }))).toHaveProperty(
      'description',
    );
    expect(datasetFormErrors(form({ name: 'A', source: 'x'.repeat(201) }))).toHaveProperty(
      'source',
    );
    expect(datasetFormErrors(form({ name: 'A', currency: 'BTC' }))).toHaveProperty('currency');
    expect(datasetFormErrors(form({ name: 'A' }))).toEqual({});
  });

  it('la creare nu trimite câmpurile opționale goale', () => {
    expect(datasetBody(form({ name: ' Vânzări ', currency: 'RON' }))).toEqual({
      name: 'Vânzări',
      currency: 'RON',
    });
  });

  it('la editare trimite doar ce s-a schimbat; textul golit devine null', () => {
    const original = { name: 'A', description: 'D', source: null, currency: 'EUR' };
    expect(
      datasetBody(form({ name: 'A', description: '', source: 'S', currency: 'EUR' }), original),
    ).toEqual({ description: null, source: 'S' });
  });

  it('la editare fără schimbări întoarce null (moneda nu ajunge la server)', () => {
    const original = { name: 'A', description: null, source: null, currency: 'EUR' };
    expect(datasetBody(form({ name: 'A', currency: 'EUR' }), original)).toBeNull();
  });
});
