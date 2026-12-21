// Funcții pure pentru zona de seturi de date: parametrii cererilor, paginarea cu cursor,
// formatarea sumelor și mesajele de eroare. Nu folosesc React, deci se testează cu Vitest în Node.

export const CURRENCIES = ['EUR', 'RON', 'USD', 'GBP'];
export const CHANNELS = ['online', 'store'];

// Aceleași liste permise ca pe server (docs/architecture.md). Serverul le validează oricum.
export const SORT_OPTIONS = [
  { value: '-date', label: 'Data, cele mai noi' },
  { value: 'date', label: 'Data, cele mai vechi' },
  { value: '-quantity', label: 'Cantitate, descrescător' },
  { value: 'quantity', label: 'Cantitate, crescător' },
  { value: '-unitPriceCents', label: 'Preț, descrescător' },
  { value: 'unitPriceCents', label: 'Preț, crescător' },
];

export const GROUP_BY_OPTIONS = [
  { value: 'month', label: 'Lună' },
  { value: 'region', label: 'Regiune' },
  { value: 'category', label: 'Categorie' },
  { value: 'channel', label: 'Canal' },
  { value: 'none', label: 'Fără grupare (total)' },
];

export const METRIC_OPTIONS = [
  { value: 'revenue', label: 'Vânzări' },
  { value: 'avgRevenue', label: 'Valoarea medie a unei vânzări' },
  { value: 'quantity', label: 'Cantitate' },
  { value: 'count', label: 'Număr de înregistrări' },
];

export const FILTER_KEYS = ['dateFrom', 'dateTo', 'region', 'category', 'product', 'channel'];
export const EMPTY_FILTERS = Object.freeze(Object.fromEntries(FILTER_KEYS.map((key) => [key, ''])));

/** Șirul de interogare pentru o cerere: valorile goale nu se trimit (serverul le-ar respinge). */
export function toSearch(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text !== '') search.set(key, text);
  }
  const result = search.toString();
  return result ? `?${result}` : '';
}

/** Doar filtrele completate, fără spații la capete. */
export function cleanFilters(filters) {
  const result = {};
  for (const key of FILTER_KEYS) {
    const value = String(filters[key] ?? '').trim();
    if (value !== '') result[key] = value;
  }
  return result;
}

/** Verificările care se pot face înainte de cerere. Serverul rămâne cel care decide. */
export function filterErrors(filters) {
  const errors = {};
  if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) {
    errors.dateTo = 'Data de sfârșit trebuie să fie după data de început';
  }
  return errors;
}

// ---------------------------------------------------------------------------------------------
// Paginarea cu cursor. Serverul dă doar `nextCursor`, deci pentru „anterioara” clientul ține
// minte cursorul cu care a cerut fiecare pagină: cursors[i] este cursorul paginii i.

export const initialPager = Object.freeze({ cursors: [null], index: 0, nextCursor: null });

export function pagerReducer(state, action) {
  switch (action.type) {
    case 'reset':
      return initialPager;
    case 'loaded':
      return { ...state, nextCursor: action.nextCursor ?? null };
    case 'next':
      if (!state.nextCursor) return state;
      return {
        cursors: [...state.cursors.slice(0, state.index + 1), state.nextCursor],
        index: state.index + 1,
        nextCursor: null,
      };
    case 'prev':
      if (state.index === 0) return state;
      return { ...state, index: state.index - 1, nextCursor: null };
    default:
      return state;
  }
}

export const currentCursor = (pager) => pager.cursors[pager.index];

// ---------------------------------------------------------------------------------------------
// Formatare. Sumele vin în subunități întregi; împărțirea la 100 se face doar la afișare.
// Moneda apare cu codul (EUR, RON), la fel în orice browser și ca în exportul CSV.

const moneyFormats = new Map();

export function formatMoney(cents, currency) {
  if (cents === null || cents === undefined) return '—';
  if (!moneyFormats.has(currency)) {
    moneyFormats.set(
      currency,
      new Intl.NumberFormat('ro-RO', { style: 'currency', currency, currencyDisplay: 'code' }),
    );
  }
  return moneyFormats.get(currency).format(cents / 100);
}

const integerFormat = new Intl.NumberFormat('ro-RO');
export const formatInteger = (value) => integerFormat.format(value);

/** Valoarea unei agregări: bani pentru revenue/avgRevenue, număr întreg în rest. */
export function formatMetric(value, metric, currency) {
  return metric === 'revenue' || metric === 'avgRevenue'
    ? formatMoney(value, currency)
    : formatInteger(value);
}

export const CHANNEL_LABELS = { online: 'Online', store: 'Magazin' };

/** Eticheta unui grup din agregare. */
export function groupLabel(key, groupBy) {
  if (key === null) return 'Total';
  if (groupBy === 'channel') return CHANNEL_LABELS[key] ?? key;
  return key;
}

// ---------------------------------------------------------------------------------------------

/** Id-ul setului din adresa paginii (/datasets/12 -> 12), sau null. */
export function datasetIdFromPath(pathname) {
  const match = /^\/datasets\/(\d+)\/?$/.exec(pathname);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Numele fișierului exportat. */
export function exportFileName(datasetId, currency) {
  return currency ? `dataset-${datasetId}-${currency}.csv` : `dataset-${datasetId}.csv`;
}

// ---------------------------------------------------------------------------------------------
// Mesaje de eroare pentru utilizator. `context` alege textul pentru 409 și 502, unde același
// status înseamnă lucruri diferite în funcție de operație.

const CONFLICT_MESSAGES = {
  delete: 'Setul nu poate fi șters: este folosit de cel puțin o analiză.',
  save: null, // se afișează mesajul serverului (nume duplicat sau monedă neschimbabilă)
};

export function errorMessage(error, context) {
  if (!error) return '';
  if (error.name === 'ApiError') {
    switch (error.status) {
      case 0:
        return 'Serverul nu răspunde. Verifică dacă este pornit și încearcă din nou.';
      case 401:
        return 'Sesiunea a expirat sau nu ești autentificat. Autentifică-te din nou.';
      case 403:
        return 'Nu ai dreptul să faci această operație.';
      case 404:
        return 'Setul de date nu există sau a fost șters.';
      case 409:
        return CONFLICT_MESSAGES[context] ?? error.message;
      case 502:
        return 'Serviciul de cursuri valutare nu răspunde și nu există un curs salvat. Exportă în moneda setului sau încearcă mai târziu.';
      case 400:
        return error.details.length
          ? error.details.map((detail) => detail.message).join(' ')
          : error.message;
      default:
        return 'A apărut o eroare neașteptată. Încearcă din nou.';
    }
  }
  return 'A apărut o eroare neașteptată. Încearcă din nou.';
}

/** Erorile serverului pe câmpuri ({ field, message }), pentru formulare. */
export function fieldErrors(error) {
  const result = {};
  for (const detail of error?.details ?? []) {
    if (detail.field && !result[detail.field]) result[detail.field] = detail.message;
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Formularul de set de date (administrare).

export const EMPTY_DATASET_FORM = Object.freeze({
  name: '',
  description: '',
  source: '',
  currency: 'EUR',
});

const LIMITS = { name: 200, description: 2000, source: 200 };

export function datasetFormErrors(values) {
  const errors = {};
  if (values.name.trim() === '') errors.name = 'Numele este obligatoriu';
  for (const [field, max] of Object.entries(LIMITS)) {
    if (!errors[field] && values[field].trim().length > max) {
      errors[field] = `Maximum ${max} de caractere`;
    }
  }
  if (!CURRENCIES.includes(values.currency)) errors.currency = 'Alege o monedă';
  return errors;
}

/** Valorile unui set existent, în forma formularului. */
export function datasetToForm(dataset) {
  return {
    name: dataset.name,
    description: dataset.description ?? '',
    source: dataset.source ?? '',
    currency: dataset.currency,
  };
}

/**
 * Corpul cererii. La creare se trimit toate câmpurile; la editare doar cele schimbate,
 * ca o monedă neschimbată să nu ajungă la server. Textul gol devine null.
 * Întoarce null dacă la editare nu s-a schimbat nimic.
 */
export function datasetBody(values, original) {
  const body = {
    name: values.name.trim(),
    description: values.description.trim() || null,
    source: values.source.trim() || null,
    currency: values.currency,
  };
  if (!original) {
    if (body.description === null) delete body.description;
    if (body.source === null) delete body.source;
    return body;
  }
  const changed = {};
  for (const [field, value] of Object.entries(body)) {
    if (value !== (original[field] ?? null)) changed[field] = value;
  }
  return Object.keys(changed).length ? changed : null;
}
