# proiect-tw

Proiect Tehnologii Web - Analiză interactivă de date

## Structura

| Folder    | Conținut                                            |
| --------- | --------------------------------------------------- |
| `server/` | API-ul REST: Node.js + Express + Sequelize + SQLite |
| `client/` | Interfața SPA: React + Vite (urmează)               |
| `docs/`   | Cerințe, arhitectură, ADR-uri, teste, capacitate    |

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

| Variabilă    | Implicit      | Rol                                                          |
| ------------ | ------------- | ------------------------------------------------------------ |
| `NODE_ENV`   | `development` | `development`, `test` sau `production`                       |
| `PORT`       | `3000`        | Portul serverului HTTP                                       |
| `DB_STORAGE` | `app.sqlite`  | Fișierul SQLite, relativ la `server/`; în teste e în memorie |

`.env` nu se urcă pe git. Pentru valori noi se actualizează `.env.example`.

### Baza de date

```bash
npm run db:migrate        # rulează migrările din server/migrations/
npm run db:migrate:undo   # anulează ultima migrare
```

Migrările sunt module ES (`export async function up/down`) și rulează în ordinea
timestamp-ului din nume. Ordinea cerută de cheile străine este în `docs/architecture.md`.

### Rulare

```bash
npm run dev     # pornește serverul și îl repornește la fiecare modificare
npm start       # pornește serverul fără repornire automată
```

Verificare: `GET http://localhost:3000/api/health` răspunde
`{ "data": { "status": "ok", "database": "ok" } }`.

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
Raportul de coverage apare în terminal și în `server/coverage/index.html`.
Excluderile din coverage sunt documentate în `server/vitest.config.js`.

### Organizarea codului

```
server/
  migrations/              migrările Sequelize
  src/
    app.js                 creează aplicația Express (fără să pornească serverul)
    server.js              pornește serverul HTTP
    config/                variabile de mediu și conexiunea la baza de date
    middleware/            middleware comun (formatul de eroare)
    modules/<zona>/        câte un folder pentru fiecare zonă (auth, datasets, analyses...)
    utils/                 AppError și alte utilitare comune
  tests/<zona>/            testele fiecărei zone
```

Un modul nou își înregistrează rutele printr-un singur rând în `src/app.js`. Erorile se aruncă
cu `new AppError(cod, mesaj, details)`; middleware-ul de erori le transformă în formatul comun
din `docs/architecture.md`.
