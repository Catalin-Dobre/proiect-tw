// Fluxul complet al zonei de conturi și administrare, prin browser:
// înregistrare → login → „acces interzis” pentru analist → adminul schimbă rolul →
// adminul publică o analiză din coada de revizuire → logout.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:5173';
const ADMIN_EMAIL = 'admin@example.com';
const ANALYST_EMAIL = 'ana@example.com';

// Parola conturilor seed: din mediu sau din server/.env.
const envFile = path.resolve(import.meta.dirname, '../../server/.env');
if (!process.env.SEED_PASSWORD && existsSync(envFile)) process.loadEnvFile(envFile);
const SEED_PASSWORD = process.env.SEED_PASSWORD;

test.use({ baseURL: BASE_URL });

// Nume unice, ca testul să meargă și de mai multe ori pe aceeași bază.
const runId = Date.now();
const newUser = { email: `e2e-${runId}@example.com`, password: `parola-e2e-${runId}` };
const analysisName = `Venit pe regiuni E2E ${runId}`;

let adminApi;
let analystApi;
let analysisId;

async function apiAs(playwright, email) {
  const context = await playwright.request.newContext({ baseURL: BASE_URL });
  const response = await context.post('/api/auth/login', {
    data: { email, password: SEED_PASSWORD },
  });
  expect(response.status(), `login prin API ca ${email}`).toBe(200);
  return context;
}

async function dataOf(response) {
  expect(response.ok(), `${response.url()} a răspuns ${response.status()}`).toBe(true);
  return (await response.json()).data;
}

async function loginInPage(page, { email, password }) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Parolă').fill(password);
  await page.getByRole('button', { name: 'Intră în cont' }).click();
}

test.beforeAll(async ({ playwright }) => {
  expect(SEED_PASSWORD, 'Setați SEED_PASSWORD (parola conturilor seed)').toBeTruthy();
  adminApi = await apiAs(playwright, ADMIN_EMAIL);
  analystApi = await apiAs(playwright, ANALYST_EMAIL);

  // Analiza care așteaptă revizuirea: creată și trimisă de un analist, prin API.
  const [dataset] = await dataOf(await analystApi.get('/api/datasets'));
  const draft = await dataOf(
    await analystApi.post('/api/analyses', {
      data: {
        name: analysisName,
        datasetId: dataset.id,
        config: { filters: {}, groupBy: 'region', metric: 'revenue', chartType: 'bar' },
      },
    }),
  );
  const submitted = await dataOf(
    await analystApi.post(`/api/analyses/${draft.id}/transitions`, {
      data: { action: 'submit', version: draft.version },
    }),
  );
  expect(submitted.status).toBe('SUBMITTED');
  analysisId = draft.id;
});

test.afterAll(async () => {
  // Pe o aplicație deja pornită, contul creat de test nu trebuie să rămână administrator.
  if (adminApi) {
    const users = await dataOf(await adminApi.get('/api/users'));
    const created = users.find((user) => user.email === newUser.email);
    if (created?.role === 'admin') {
      await dataOf(
        await adminApi.patch(`/api/users/${created.id}/role`, { data: { role: 'analyst' } }),
      );
    }
  }
  await adminApi?.dispose();
  await analystApi?.dispose();
});

test('cont nou, acces interzis, schimbarea rolului, publicarea unei analize, logout', async ({
  page,
  browser,
}) => {
  const menu = page.getByRole('navigation', { name: 'Meniu principal' });

  await test.step('un vizitator își creează cont', async () => {
    await page.goto('/register');
    await page.getByLabel('Email').fill(newUser.email);
    await page.getByLabel('Parolă', { exact: true }).fill(newUser.password);
    await page.getByLabel('Confirmă parola').fill(newUser.password);
    await page.getByRole('button', { name: 'Creează contul' }).click();

    await expect(page).toHaveURL('/login');
    await expect(page.getByText('Contul a fost creat.')).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveValue(newUser.email);
  });

  await test.step('se autentifică și este analist', async () => {
    await loginInPage(page, newUser);
    await expect(menu.getByText(newUser.email)).toContainText('(analist)');
    await expect(menu.getByRole('link', { name: 'Utilizatori' })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: 'Revizuire analize' })).toHaveCount(0);
  });

  await test.step('nu poate intra pe paginile de admin, nici prin adresă', async () => {
    for (const adminPage of ['/admin/users', '/admin/review']) {
      await page.goto(adminPage);
      await expect(page.getByRole('heading', { name: 'Acces interzis' })).toBeVisible();
    }
    // Interfața doar ascunde paginile; dreptul e verificat de server.
    expect((await page.request.get('/api/users')).status()).toBe(403);
  });

  // Adminul lucrează în alt browser, cu sesiunea lui.
  const adminContext = await browser.newContext({ baseURL: BASE_URL, locale: 'ro-RO' });
  const adminPage = await adminContext.newPage();

  await test.step('adminul se autentifică și ajunge la pagina cerută', async () => {
    await adminPage.goto('/admin/users');
    await expect(adminPage).toHaveURL('/login');
    await loginInPage(adminPage, { email: ADMIN_EMAIL, password: SEED_PASSWORD });
    await expect(adminPage).toHaveURL('/admin/users');
    await expect(adminPage.getByRole('heading', { name: 'Utilizatori' })).toBeVisible();
  });

  await test.step('adminul schimbă rolul contului nou', async () => {
    await adminPage.getByLabel('Caută după email').fill(newUser.email);
    const row = adminPage.getByRole('row').filter({ hasText: newUser.email });
    await row.getByRole('button', { name: 'Fă administrator' }).click();

    await expect(adminPage.getByRole('status')).toHaveText(
      `${newUser.email} are acum rolul administrator.`,
    );
    await expect(row.getByRole('cell', { name: 'Administrator', exact: true })).toBeVisible();

    // Rolul nou se aplică imediat, fără un nou login.
    await page.goto('/admin/users');
    await expect(page.getByRole('heading', { name: 'Utilizatori' })).toBeVisible();
  });

  await test.step('adminul publică analiza din coada de revizuire', async () => {
    await adminPage.getByRole('link', { name: 'Revizuire analize' }).click();
    const card = adminPage.getByRole('listitem').filter({
      has: adminPage.getByRole('heading', { name: analysisName }),
    });
    await expect(card).toContainText(ANALYST_EMAIL);
    await card.getByRole('button', { name: 'Publică' }).click();

    await expect(adminPage.getByRole('status')).toContainText(
      `Analiza „${analysisName}” a fost publicată`,
    );
    await expect(card).toHaveCount(0);

    const published = await dataOf(await analystApi.get(`/api/analyses/${analysisId}`));
    expect(published.status).toBe('PUBLISHED');
  });

  await test.step('adminul se deconectează, iar sesiunea nu mai e valabilă', async () => {
    await adminPage.getByRole('button', { name: 'Deconectare' }).click();
    await expect(adminPage).toHaveURL('/login');
    expect((await adminPage.request.get('/api/auth/me')).status()).toBe(401);

    await adminPage.goto('/admin/users');
    await expect(adminPage).toHaveURL('/login');
  });

  await adminContext.close();
});
