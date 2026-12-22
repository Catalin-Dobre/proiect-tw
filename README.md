# proiect-tw

Proiect Tehnologii Web (2026–2027), tema 8: **Analiză interactivă de date**, cu pachetele **WRK**
(calcule în Web Worker) și **DBP** (interogări și volum de date).

Aplicația este un instrument intern pentru o echipă de analiști. Analiștii explorează seturi de
vânzări cu 100.000 de înregistrări (filtre, paginare, agregări cu grafic), exportă CSV, opțional în
altă monedă, și salvează analize pe care un administrator le publică sau le respinge.

Echipa: Catalin, Vali, Alexandru.

## Cuprins

- [Pornire rapidă](#pornire-rapidă)
- [Structura](#structura)
- [Backend](#backend-server) · [Interfața](#interfața-client)
- [Pornire în producție](#pornire-în-producție)
- [Teste și măsurători](#teste-și-măsurători)
- [Documentație](#documentație)

## Cerințe

- **Node.js 26 LTS** (verificare: `node -v`). Toată echipa folosește aceeași versiune majoră.
- npm 11 (vine cu Node.js).
- Doar pentru testele E2E: Chromium, instalat de Playwright (vezi [Teste E2E](#teste-e2e)).
- Doar pentru testul de încărcare: [k6](https://k6.io).

Nu e nevoie de o bază de date instalată separat, de Docker sau de servicii plătite.

## Pornire rapidă

1. **Serverul**, într-un terminal, din rădăcina proiectului:

   ```bash
   cd server
   npm ci
   cp .env.example .env
   ```

   În `server/.env` se completează `JWT_SECRET` (minimum 32 de caractere) și `SEED_PASSWORD`
   (minimum 8 caractere, parola conturilor de test). Apoi:

   ```bash
   npm run db:migrate
   npm run db:seed
   npm run dev
   ```

2. **Interfața**, în alt terminal, tot din rădăcina proiectului:

   ```bash
   cd client
   npm ci
   npm run dev
   ```

3. Se deschide http://localhost:5173 și se intră cu `ana@example.com` (analist) sau
   `admin@example.com` (administrator), cu parola din `SEED_PASSWORD`.

Comenzile merg la fel în PowerShell și în bash. Unde diferă, sunt date ambele variante.
Scenariul de prezentare este în [`docs/demo.md`](docs/demo.md).

## Structura

| Folder      | Conținut                                                     |
| ----------- | ------------------------------------------------------------ |
| `server/`   | API-ul REST: Node.js + Express + Sequelize + SQLite          |
| `client/`   | Interfața SPA: React + Vite + React Router; testele E2E      |
| `loadtest/` | Testul de încărcare (k6) și rezultatele lui                  |
| `docs/`     | Cerințe, arhitectură, securitate, ADR-uri, teste, capacitate |

## Backend (`server/`)

Toate comenzile de mai jos se rulează din folderul `server/`.

### Instalare

```bash
cd server
npm ci
cp .env.example .env
```

`npm ci` instalează exact versiunile din `package-lock.json`. La dezvoltare se poate folosi și
`npm install`.

`sqlite3` are un script de instalare (descarcă sau compilează partea nativă). npm 11 rulează
doar scripturile aprobate, iar aprobarea pentru `sqlite3` este deja salvată în `package.json`
(`allowScripts`), deci nu mai e nimic de făcut.

Dacă instalarea afișează totuși `install-scripts not yet covered by allowScripts` pentru
`sqlite3` (de exemplu după o actualizare a versiunii), rulați:

```bash
npm install-scripts approve sqlite3
npm rebuild sqlite3
```

### Variabile de mediu (`.env`)

| Variabilă              | Implicit                      | Rol                                                                                       |
| ---------------------- | ----------------------------- | ----------------------------------------------------------------------------------------- |
| `NODE_ENV`             | `development`                 | `development`, `test` sau `production`                                                    |
| `PORT`                 | `3000`                        | Portul serverului HTTP                                                                    |
| `DB_STORAGE`           | `app.sqlite`                  | Fișierul SQLite, relativ la `server/`; în teste e în memorie                              |
| `JWT_SECRET`           | — (obligatoriu)               | Secretul sesiunilor, minimum 32 de caractere                                              |
| `SESSION_HOURS`        | `8`                           | Durata unei sesiuni, în ore                                                               |
| `BCRYPT_ROUNDS`        | `12`                          | Costul bcrypt (10–15); în teste e 4                                                       |
| `CLIENT_ORIGIN`        | `http://localhost:5173`       | Frontendul căruia CORS îi permite cereri cu cookie                                        |
| `CLIENT_DIST`          | `../client/dist`              | Doar în producție: folderul interfeței construite, relativ la `server/`                   |
| `SEED_PASSWORD`        | —                             | Parola conturilor de test create de `npm run db:seed`                                     |
| `RATES_API_URL`        | `https://api.frankfurter.dev` | Serviciul de cursuri valutare; fără internet, simulatorul local (`http://localhost:4010`) |
| `RATES_TIMEOUT_MS`     | `3000`                        | Cât așteptăm un răspuns de la serviciul de cursuri, per încercare (50–30000)              |
| `RATES_RETRIES`        | `2`                           | Reîncercări după prima încercare (0–5)                                                    |
| `RATES_RETRY_DELAY_MS` | `200`                         | Pauza dintre încercări (0–5000)                                                           |

`.env` nu se urcă pe git. Pentru valori noi se actualizează `.env.example`.

Un secret nou pentru `JWT_SECRET` se generează cu:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

### Baza de date

```bash
npm run db:migrate        # rulează migrările din server/migrations/
npm run db:migrate:undo   # anulează ultima migrare
npm run db:seed           # conturile de test + seturile de date
npm run db:seed:undo      # șterge datele create de seed
```

`npm run db:seed` rulează doar în dezvoltare: cu `NODE_ENV=production` refuză să creeze conturile de
test. Creează conturile și două seturi de date sintetice, generate cu seed fix (aceleași rânduri la
fiecare rulare), ambele ale contului `admin@example.com`:

| Set de date                | Rânduri |
| -------------------------- | ------- |
| `Vanzari retail 2023-2025` | 100.000 |
| `Vanzari retail - set mic` | 20.000  |

Durează câteva secunde. La o nouă rulare, seturile se șterg și se creează din nou. Dacă există deja
analize salvate pe ele, seed-ul se oprește cu `FOREIGN KEY constraint failed`, ca să nu piardă
analizele. Pentru o bază nouă, cu serverul oprit, se șterge `server/app.sqlite` și se rulează din nou
migrările și seed-ul.

Migrările și seed-urile sunt module ES (`export async function up/down`) și rulează în ordinea
timestamp-ului din nume. Ordinea cerută de cheile străine este în `docs/architecture.md`.

Conturi de test create de `npm run db:seed`, toate cu parola din `SEED_PASSWORD`:

| Email               | Rol       |
| ------------------- | --------- |
| `admin@example.com` | `admin`   |
| `ana@example.com`   | `analyst` |
| `bob@example.com`   | `analyst` |

### Rulare

```bash
npm run dev     # pornește serverul și îl repornește la fiecare modificare
npm start       # pornește serverul fără repornire automată
```

Verificare: `GET http://localhost:3000/api/health` răspunde
`{ "data": { "status": "ok", "database": "ok" } }`.

Fără internet, cursurile valutare pot veni de la simulatorul local:

```bash
node src/modules/integrations/simulatorServer.js   # pornește pe http://localhost:4010
```

apoi în `.env`: `RATES_API_URL=http://localhost:4010`. Variabila `SIMULATOR_MODE` alege
comportamentul (`ok`, `timeout`, `error500`, `rate429`, `duplicate`, `malformed`).

### Organizarea codului

```
server/
  migrations/              migrările Sequelize
  seeders/                 datele de test (sequelize-cli)
  src/
    app.js                 creează aplicația Express (fără să pornească serverul)
    server.js              pornește serverul HTTP
    config/                variabile de mediu și conexiunea la baza de date
    middleware/            middleware comun: erori, autentificare, validare
    modules/<zona>/        câte un folder pentru fiecare zonă (auth, users, datasets, analyses...)
    utils/                 AppError, verificarea proprietarului
  tests/<zona>/            testele fiecărei zone
  tests/helpers/           helperi comuni pentru teste (schemă, utilizatori autentificați)
```

Un modul nou își înregistrează rutele printr-un singur rând în `src/app.js`. Erorile se aruncă
cu `new AppError(cod, mesaj, details)`; middleware-ul de erori le transformă în formatul comun
din `docs/architecture.md`.

### Autentificare și drepturi în rutele unui modul

```js
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { assertOwnerOrAdmin } from '../../utils/ownership.js';

router.get('/', requireAuth, handler); // orice utilizator autentificat
router.post('/', requireAuth, requireRole('admin'), validate(schema), handler); // doar admin

// în serviciu, după ce resursa a fost încărcată:
assertOwnerOrAdmin(req.user, resource.ownerId); // 403 dacă nu e proprietar sau admin
```

`req.user` are forma `{ id, email, role }` și e citit din baza de date la fiecare cerere.
Detaliile despre sesiune, CORS și erori sunt în `docs/security.md`.

### Teste de integrare cu autentificare

```js
import { createUser, loginAs } from '../helpers/auth.js';
import { migrateDown, migrateUp } from '../helpers/database.js';

beforeAll(migrateUp); // schema reală, din toate migrările, în baza din memorie
afterAll(migrateDown);

const admin = await createUser('admin@example.com', 'admin');
const agent = await loginAs(createApp(), admin); // agent Supertest cu cookie de sesiune
await agent.get('/api/users');
```

## Interfața (`client/`)

```bash
cd client
npm ci
npm run dev       # http://localhost:5173, cu cererile /api trimise la serverul de pe portul 3000
npm run build     # construiește versiunea de producție în client/dist
```

Dacă serverul rulează pe alt port, adresa lui se dă în `API_TARGET`:

```bash
API_TARGET=http://localhost:4000 npm run dev                # bash
$env:API_TARGET='http://localhost:4000'; npm run dev        # PowerShell
```

```
client/
  e2e/<zona>.spec.js       testele E2E (Playwright)
  src/
    app/                   cadrul: sesiune, meniu, protecția paginilor, 404
    api/client.js          singurul loc care face cereri HTTP
    features/<zona>/       paginile fiecărei zone; routes.jsx le leagă automat în aplicație
```

O pagină nouă apare în aplicație doar prin `features/<zona>/routes.jsx`. Formatul și regulile sunt
în [`docs/architecture.md`](docs/architecture.md#frontend).

## Pornire în producție

În producție, serverul Express livrează și interfața construită, deci totul merge pe un singur
port, fără Vite. Dependențele, `server/.env` și baza de date se pregătesc ca la
[Pornire rapidă](#pornire-rapidă). Migrările și seed-ul se rulează **înainte**, fără
`NODE_ENV=production`.

1. Se construiește interfața:

   ```bash
   cd client
   npm run build
   ```

2. Se pornește serverul, din `server/`:

   ```bash
   NODE_ENV=production npm start                  # bash
   $env:NODE_ENV='production'; npm start          # PowerShell
   ```

3. Se deschide http://localhost:3000.

Dacă interfața nu este construită, serverul nu pornește și spune ce comandă lipsește. În PowerShell,
variabila rămâne setată până la închiderea terminalului; se scoate cu `Remove-Item Env:NODE_ENV`.

Cookie-ul de sesiune este `Secure` în producție: browserele îl acceptă pe `http://localhost`, dar pe
orice altă adresă este nevoie de HTTPS. Detalii în [`docs/security.md`](docs/security.md#modul-producție).

## Teste și măsurători

| Ce                             | Unde      | Comandă                                 | Rezultate și explicații                                                                         |
| ------------------------------ | --------- | --------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Testele serverului             | `server/` | `npm test`                              | [`docs/testing.md`](docs/testing.md)                                                            |
| Coverage                       | `server/` | `npm run coverage`                      | [`docs/coverage.md`](docs/coverage.md)                                                          |
| Testele unitare ale clientului | `client/` | `npm test`                              | [`docs/testing.md`](docs/testing.md)                                                            |
| Teste E2E                      | `client/` | `npm run e2e`                           | [Teste E2E](#teste-e2e)                                                                         |
| Benchmark DBP                  | `server/` | `node --expose-gc scripts/bench/dbp.js` | [`docs/packages/dbp.md`](docs/packages/dbp.md)                                                  |
| Test de încărcare              | rădăcină  | `node loadtest/run.js`                  | [`docs/capacity.md`](docs/capacity.md#rezultate-m3), [`loadtest/README.md`](loadtest/README.md) |

### Testele serverului și coverage

```bash
cd server
npm test               # toate testele (Vitest + Supertest)
npm run test:watch     # rulează testele la fiecare modificare
npm run coverage       # teste + raport de coverage (statement și branch)
npm run lint           # ESLint
npm run format         # formatează codul cu Prettier
npm run format:check   # verifică formatarea fără să modifice fișierele
```

Testele folosesc o bază SQLite în memorie, deci nu ating `app.sqlite`. Raportul de coverage apare în
terminal și în `server/coverage/index.html`. Pragurile (70% statement, 60% branch) se verifică pe tot
backendul și separat pe fiecare modul; sub prag, `npm run coverage` se termină cu eroare.

### Teste E2E

O singură dată, după instalarea dependențelor din `server/` și `client/`:

```bash
cd client
npx playwright install chromium
```

Apoi, din `client/`:

```bash
npm run e2e               # toate fluxurile
npm run e2e -- explore    # doar fișierele cu „explore” în nume
```

Comanda pornește singură serverul și interfața, pe porturile 3100 și 5174, cu o bază de date nouă la
fiecare rulare. Nu e nevoie de servere pornite și nici de `server/.env`, iar `app.sqlite` nu e atins.
Raportul se deschide cu `npx playwright show-report`.

Pentru o aplicație deja pornită, de exemplu în producție, se dă adresa ei. Testele folosesc atunci
baza acelei aplicații și lasă în ea conturile și analizele create:

```bash
E2E_BASE_URL=http://localhost:3000 npm run e2e                 # bash
$env:E2E_BASE_URL='http://localhost:3000'; npm run e2e         # PowerShell
```

### Benchmark DBP

```bash
cd server
node --expose-gc scripts/bench/dbp.js
```

Creează o bază separată (`scripts/bench/bench.sqlite`, ignorată de git), o populează cu aceleași
120.000 de rânduri și măsoară interogările urmărite, fără și cu indexuri. Rezultatele se scriu în
`server/scripts/bench/results/`.

### Test de încărcare

```bash
node loadtest/run.js      # din rădăcina proiectului
```

Are nevoie de k6 (pe Windows: `winget install k6`) și durează în jur de 15 minute: trei niveluri de
încărcare (5, 20 și 40 de utilizatori), saturația și scenariile suplimentare, pe o bază separată.
Varianta scurtă și opțiunile sunt în [`loadtest/README.md`](loadtest/README.md).

## Documentație

| Document                                       | Conținut                                                      |
| ---------------------------------------------- | ------------------------------------------------------------- |
| [`docs/requirements.md`](docs/requirements.md) | Roluri, cazuri de utilizare, fluxuri, reguli și invariante    |
| [`docs/architecture.md`](docs/architecture.md) | Arhitectura, schema bazei de date, contractul API, frontendul |
| [`docs/security.md`](docs/security.md)         | Parole, sesiune, drepturi, CORS, producție                    |
| [`docs/testing.md`](docs/testing.md)           | Planul de teste și testele negative                           |
| [`docs/coverage.md`](docs/coverage.md)         | Rezultatele de coverage, excluderi, zone insuficient testate  |
| [`docs/capacity.md`](docs/capacity.md)         | Ipotezele de sarcină și rezultatele testului de încărcare     |
| [`docs/packages/dbp.md`](docs/packages/dbp.md) | Pachetul DBP: alternative, măsurători, limite                 |
| [`docs/packages/wrk.md`](docs/packages/wrk.md) | Pachetul WRK: alternative, plan de măsurare, limite           |
| [`docs/adr/`](docs/adr/)                       | Deciziile de arhitectură                                      |
| [`docs/ai-usage.md`](docs/ai-usage.md)         | Cum am folosit uneltele AI                                    |
| [`docs/demo.md`](docs/demo.md)                 | Pregătirea și scenariul demonstrației                         |
