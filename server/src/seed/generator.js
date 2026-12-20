// Generator determinist de vânzări retail sintetice.
// Aceeași valoare de seed produce mereu aceleași rânduri, deci baza
// pentru benchmark-ul DBP se poate reface identic.

export const REGIONS = [
  'Bucuresti-Ilfov',
  'Centru',
  'Nord-Est',
  'Nord-Vest',
  'Sud-Est',
  'Sud-Muntenia',
  'Sud-Vest Oltenia',
  'Vest',
];

export const CHANNELS = ['online', 'store'];

// Prețurile sunt în subunități (bani, cenți), ca numere întregi.
export const CATEGORIES = {
  Electronice: {
    products: ['Telefon', 'Laptop', 'Casti', 'Tableta', 'Monitor'],
    minPriceCents: 9_900,
    maxPriceCents: 499_900,
  },
  Alimente: {
    products: ['Cafea', 'Ciocolata', 'Ulei', 'Paste', 'Branza'],
    minPriceCents: 199,
    maxPriceCents: 9_900,
  },
  Imbracaminte: {
    products: ['Tricou', 'Blugi', 'Geaca', 'Pantofi', 'Fular'],
    minPriceCents: 2_900,
    maxPriceCents: 79_900,
  },
  Casa: {
    products: ['Lampa', 'Perna', 'Cana', 'Covor', 'Raft'],
    minPriceCents: 1_500,
    maxPriceCents: 149_900,
  },
  Sport: {
    products: ['Minge', 'Bicicleta', 'Rucsac', 'Gantera', 'Cort'],
    minPriceCents: 3_900,
    maxPriceCents: 299_900,
  },
};

const CATEGORY_NAMES = Object.keys(CATEGORIES);
const DAY_MS = 24 * 60 * 60 * 1000;

// Mulberry32: PRNG mic, rapid și determinist. Întoarce numere în [0, 1).
// Math.random() nu se poate folosi, pentru că nu acceptă seed.
export function createRandom(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

// Întreg uniform în intervalul închis [min, max].
function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

function pick(random, items) {
  return items[Math.floor(random() * items.length)];
}

function parseDay(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new Error(`Data trebuie să fie YYYY-MM-DD: ${text}`);
  }
  const time = Date.parse(`${text}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== text) {
    throw new Error(`Dată inexistentă: ${text}`);
  }
  return time;
}

// Produce rândurile unul câte unul, fără să le țină pe toate în memorie.
// Datele nu sunt în ordine cronologică, ca într-o încărcare reală, deci
// ordinea după id diferă de ordinea după dată.
export function* generateRecords({
  seed,
  count,
  datasetId,
  startDate = '2023-01-01',
  endDate = '2025-12-31',
}) {
  if (!Number.isInteger(count) || count < 0) {
    throw new Error('count trebuie să fie un întreg >= 0');
  }
  const start = parseDay(startDate);
  const days = Math.round((parseDay(endDate) - start) / DAY_MS);
  if (days < 0) {
    throw new Error('endDate trebuie să fie după startDate');
  }

  const random = createRandom(seed);
  for (let i = 0; i < count; i += 1) {
    const category = pick(random, CATEGORY_NAMES);
    const { products, minPriceCents, maxPriceCents } = CATEGORIES[category];
    yield {
      datasetId,
      date: new Date(start + randomInt(random, 0, days) * DAY_MS).toISOString().slice(0, 10),
      region: pick(random, REGIONS),
      category,
      product: pick(random, products),
      channel: pick(random, CHANNELS),
      quantity: randomInt(random, 1, 10),
      unitPriceCents: randomInt(random, minPriceCents, maxPriceCents),
    };
  }
}

// Grupează rândurile în loturi, pentru inserarea cu bulkCreate.
export function* inBatches(rows, size) {
  if (!Number.isInteger(size) || size < 1) {
    throw new Error('size trebuie să fie un întreg >= 1');
  }
  let batch = [];
  for (const row of rows) {
    batch.push(row);
    if (batch.length === size) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length > 0) {
    yield batch;
  }
}
