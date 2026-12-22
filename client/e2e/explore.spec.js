// Fluxul complet al zonei de seturi de date, prin browser:
// login ca analist (prin API) → alege setul din catalog → filtrează după regiune și categorie →
// parcurge pagini înainte și înapoi → vede agregarea ca grafic → descarcă exportul CSV și
// verifică antetul, numărul de rânduri și că toate respectă filtrele.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:5173';
const ANALYST_EMAIL = 'ana@example.com';
const PAGE_SIZE = 50;
const CSV_HEADER = 'id,date,region,category,product,channel,quantity,unitPrice,total,currency';

// Parola conturilor seed: din mediu sau din server/.env.
const envFile = path.resolve(import.meta.dirname, '../../server/.env');
if (!process.env.SEED_PASSWORD && existsSync(envFile)) process.loadEnvFile(envFile);
const SEED_PASSWORD = process.env.SEED_PASSWORD;

test.use({ baseURL: BASE_URL });

async function dataOf(response) {
  expect(response.ok(), `${response.url()} a răspuns ${response.status()}`).toBe(true);
  return (await response.json()).data;
}

/** Textul fiecărui rând din tabelul de înregistrări (pagina afișată acum). */
async function visibleRows(table) {
  return table
    .locator('tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) => [...row.cells].map((cell) => cell.textContent.trim())),
    );
}

test('filtrează un set, parcurge pagini, vede graficul și exportă CSV', async ({ page }) => {
  expect(SEED_PASSWORD, 'Setați SEED_PASSWORD (parola conturilor seed)').toBeTruthy();

  // Login prin API, în contextul browserului: cookie-ul de sesiune ajunge direct în pagină.
  const api = page.context().request;
  const login = await api.post('/api/auth/login', {
    data: { email: ANALYST_EMAIL, password: SEED_PASSWORD },
  });
  expect(login.status(), `login prin API ca ${ANALYST_EMAIL}`).toBe(200);

  // Setul cel mai mare și o regiune și o categorie care există în el. Numărul de rânduri
  // așteptat vine de la server, ca testul să meargă pe orice bază, nu doar pe seed.
  const datasets = await dataOf(await api.get('/api/datasets'));
  const dataset = datasets.reduce((big, item) => (item.rowCount > big.rowCount ? item : big));
  const firstKey = async (groupBy) => {
    const result = await dataOf(
      await api.get(`/api/datasets/${dataset.id}/aggregate`, {
        params: { groupBy, metric: 'count' },
      }),
    );
    return result.groups[0].key;
  };
  const region = await firstKey('region');
  const category = await firstKey('category');
  const total = await dataOf(
    await api.get(`/api/datasets/${dataset.id}/aggregate`, {
      params: { groupBy: 'none', metric: 'count', region, category },
    }),
  );
  const expectedRows = total.groups[0].value;
  expect(expectedRows, 'filtrul trebuie să aibă cel puțin două pagini').toBeGreaterThan(
    PAGE_SIZE * 2,
  );

  const table = page
    .getByRole('table')
    .filter({ has: page.getByRole('columnheader', { name: 'Produs' }) });
  const pager = page.getByRole('navigation', { name: 'Paginare' });

  await test.step('alege setul din catalog', async () => {
    await page.goto('/datasets');
    await page.getByRole('link', { name: dataset.name }).click();
    await expect(page).toHaveURL(`/datasets/${dataset.id}`);
    await expect(page.getByRole('heading', { level: 1, name: dataset.name })).toBeVisible();
    await expect(table.locator('tbody tr')).toHaveCount(PAGE_SIZE);
  });

  await test.step('filtrează după regiune și categorie', async () => {
    const filters = page.getByRole('form', { name: 'Filtre' });
    // Opțiunile listelor vin de la server; se așteaptă până apar.
    await expect(filters.getByLabel('Regiune').locator('option', { hasText: region })).toHaveCount(
      1,
    );
    await expect(
      filters.getByLabel('Categorie').locator('option', { hasText: category }),
    ).toHaveCount(1);
    await filters.getByLabel('Regiune').selectOption(region);
    await filters.getByLabel('Categorie').selectOption(category);
    await filters.getByRole('button', { name: 'Aplică filtrele' }).click();

    // Coloanele 2 și 3 din tabel sunt regiunea și categoria.
    await expect
      .poll(async () => (await visibleRows(table)).every((row) => row[1] === region))
      .toBe(true);
    const rows = await visibleRows(table);
    expect(rows).toHaveLength(PAGE_SIZE);
    expect(rows.every((row) => row[2] === category)).toBe(true);
  });

  await test.step('parcurge pagini fără să piardă sau să repete rânduri', async () => {
    const first = await visibleRows(table);
    await pager.getByRole('button', { name: 'Următoarea' }).click();
    await expect(pager).toContainText('Pagina 2');
    await expect(pager).not.toContainText('se încarcă');
    const second = await visibleRows(table);

    expect(second).toHaveLength(PAGE_SIZE);
    expect(second.every((row) => row[1] === region && row[2] === category)).toBe(true);
    // Ordinea e după dată, descrescător: pagina 2 nu începe după o dată mai nouă decât
    // ultimul rând din pagina 1, iar niciun rând nu apare pe ambele pagini.
    expect(second[0][0] <= first.at(-1)[0]).toBe(true);
    const firstSet = new Set(first.map((row) => row.join('|')));
    expect(second.filter((row) => firstSet.has(row.join('|')))).toEqual([]);

    await pager.getByRole('button', { name: 'Anterioara' }).click();
    await expect(pager).toContainText('Pagina 1');
    await expect(pager).not.toContainText('se încarcă');
    expect(await visibleRows(table)).toEqual(first);
  });

  await test.step('vede agregarea pe categorii ca grafic', async () => {
    await page.getByLabel('Grupare').selectOption('category');
    await page.getByLabel('Indicator').selectOption('count');

    const chart = page.getByRole('img', { name: /Grafic: Număr de înregistrări/ });
    await expect(chart).toBeVisible();
    // Graficul cu bare e desenat (SVG), cu o singură bară: filtrul lasă o singură categorie.
    await expect(chart.locator('.recharts-bar-rectangle')).toHaveCount(1);

    const groups = page
      .getByRole('table')
      .filter({ has: page.getByRole('columnheader', { name: 'Grup' }) });
    await expect(groups.locator('tbody tr')).toHaveCount(1);
    await expect(groups.locator('tbody tr td').first()).toHaveText(category);
    const shown = await groups.locator('tbody tr td').nth(1).textContent();
    expect(Number(shown.replace(/\D/g, ''))).toBe(expectedRows);
  });

  await test.step('descarcă exportul CSV cu aceleași filtre', async () => {
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descarcă CSV' }).click();
    const download = await downloadPromise;
    await expect(page.getByText('Fișierul a fost descărcat.')).toBeVisible();

    expect(download.suggestedFilename()).toBe(`dataset-${dataset.id}.csv`);
    const lines = readFileSync(await download.path(), 'utf8')
      .split('\r\n')
      .filter(Boolean);

    expect(lines[0]).toBe(CSV_HEADER);
    expect(lines).toHaveLength(expectedRows + 1);

    // Fiecare rând respectă filtrele și moneda setului, iar id-urile nu se repetă.
    const records = lines.slice(1).map((line) => line.split(','));
    expect(records.filter((fields) => fields[2] !== region || fields[3] !== category)).toEqual([]);
    expect(records.every((fields) => fields[9] === dataset.currency)).toBe(true);
    expect(new Set(records.map((fields) => fields[0])).size).toBe(expectedRows);
  });
});
