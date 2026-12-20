# proiect-tw

Proiect Tehnologii Web - Analiză interactivă de date

## Structura

| Folder    | Conținut                                                       |
| --------- | -------------------------------------------------------------- |
| `server/` | API-ul REST: Node.js + Express + Sequelize + SQLite            |
| `client/` | Interfața SPA: React + Vite (schelet, vezi `client/README.md`) |
| `docs/`   | Cerințe, arhitectură, ADR-uri, teste, capacitate               |

## Cerințe

- **Node.js 26 LTS** (verificare: `node -v`). Toată echipa folosește aceeași versiune majoră.
- npm 11 (vine cu Node.js).

## Backend (`server/`)

Toate comenzile de mai jos se rulează din folderul `server/`.

### Instalare

```bash
cd server
npm install
cp .env.example .env
```

`sqlite3` are un script de instalare (descarcă sau compilează partea nativă). npm 11 rulează
doar scripturile aprobate, iar aprobarea pentru `sqlite3` este deja salvată în `package.json`
(`allowScripts`), deci `npm install` ajunge.

Dacă `npm install` afișează totuși `install-scripts not yet covered by allowScripts` pentru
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
npm run db:seed           # conturile de test + seturile de date (se poate rula de mai multe ori)
npm run db:seed:undo      # șterge datele create de seed
```

`npm run db:seed` creează conturile de test și două seturi de date sintetice, generate cu seed
fix (aceleași rânduri la fiecare rulare), ambele ale contului `admin@example.com`:

| Set de date                | Rânduri |
| -------------------------- | ------- |
| `Vanzari retail 2023-2025` | 100.000 |
| `Vanzari retail - set mic` | 20.000  |

Durează câteva secunde. La o nouă rulare, seturile se șterg și se creează din nou.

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

### Benchmark DBP

```bash
node --expose-gc scripts/bench/dbp.js
```

Creează o bază separată (`scripts/bench/bench.sqlite`, ignorată de git), o populează cu aceleași
120.000 de rânduri și măsoară interogările urmărite, fără și cu indexuri. Rezultatele se scriu
în `scripts/bench/results/`; explicația și criteriile sunt în `docs/packages/dbp.md`.

### Teste și calitatea codului

```bash
npm test               # rulează toate testele (Vitest + Supertest)
npm run test:watch     # rulează testele la fiecare modificare
npm run coverage       # teste + raport de coverage (statement și branch)
npm run lint           # ESLint
npm run format         # formatează codul cu Prettier
npm run format:check   # verifică formatarea fără să modifice fișierele
```

Testele folosesc o bază de date SQLite în memorie, deci nu ating `app.sqlite`.
Raportul de coverage apare în terminal și în `server/coverage/index.html`. Pragurile (70%
statement, 60% branch), excluderile, rezultatele și zonele insuficient testate sunt în
`docs/coverage.md`. Pragul se verifică pe tot backendul și separat pe fiecare modul; dacă
acoperirea scade sub prag, `npm run coverage` se termină cu eroare.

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
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { assertOwnerOrAdmin } from "../../utils/ownership.js";

router.get("/", requireAuth, handler); // orice utilizator autentificat
router.post("/", requireAuth, requireRole("admin"), validate(schema), handler); // doar admin

// în serviciu, după ce resursa a fost încărcată:
assertOwnerOrAdmin(req.user, resource.ownerId); // 403 dacă nu e proprietar sau admin
```

`req.user` are forma `{ id, email, role }` și e citit din baza de date la fiecare cerere.
Detaliile despre sesiune, CORS și erori sunt în `docs/security.md`.

### Teste de integrare cu autentificare

```js
import { createUser, loginAs } from "../helpers/auth.js";
import { migrateDown, migrateUp } from "../helpers/database.js";

beforeAll(migrateUp); // schema reală, din toate migrările, în baza din memorie
afterAll(migrateDown);

const admin = await createUser("admin@example.com", "admin");
const agent = await loginAs(createApp(), admin); // agent Supertest cu cookie de sesiune
await agent.get("/api/users");
```
