# Arhitectură

## Schița de arhitectură

```mermaid
flowchart LR
    subgraph browser["Browser"]
        ui["SPA React + Vite"]
        worker["Web Worker (M3)"]
        ui <--> worker
    end
    subgraph server["Server Node.js + Express"]
        mw["Middleware: autentificare, roluri, validare, erori"]
        auth["auth, users"]
        datasets["datasets"]
        analyses["analyses"]
        integrations["integrations"]
        mw --> auth
        mw --> datasets
        mw --> analyses
        mw --> integrations
        datasets -->|"curs valutar la export"| integrations
    end
    db[("SQLite")]
    ext["Frankfurter sau simulator local"]
    ui -->|"HTTP/JSON, CSV"| mw
    auth --> db
    datasets --> db
    analyses --> db
    integrations -->|"cache cursuri"| db
    integrations -->|"timeout, reîncercări limitate"| ext
```

Aplicația este un monolit modular: un singur server, cu un folder pentru fiecare zonă în `server/src/modules/`. Volumul și numărul de utilizatori nu justifică microservicii.

### Straturile unui modul

| Strat | Responsabilitate |
|---|---|
| Rută | Verifică autentificarea și rolul, validează intrarea, trimite răspunsul. |
| Serviciu | Aplică regulile de business și drepturile pe obiect. Nu cunoaște HTTP. |
| Model / interogare | Accesează baza de date. Constrângerile din schemă sunt ultima protecție. |

Erorile ajung la un singur middleware, care produce formatul comun. Un modul folosește alt modul doar prin serviciul acestuia, nu direct prin tabele.

### Decizii pentru modulul `datasets`

- **Un singur constructor de filtre** este folosit de listare, agregări și export. Astfel exportul conține exact rândurile pe care le vede utilizatorul.
- **Exportul citește în loturi**, cu același cursor ca listarea, și scrie fiecare lot în răspuns. Nu ține toate rândurile în memorie.
- **Cursul valutar se obține înainte de primul byte trimis.** Dacă serviciul extern cade, clientul primește o eroare clară, nu un fișier incomplet.
- **Pentru WRK (M3)**, clientul poate lua setul de date prin export, într-o singură cerere, în loc de 1.000 de pagini a câte 100 de rânduri.

## Frontend

Interfața este o aplicație React cu o singură pagină (SPA), construită cu Vite, în `client/`. La fel ca serverul, este împărțită pe zone: fiecare membru al echipei are folderul lui în `client/src/features/`, iar cadrul comun leagă paginile automat.

### Structura

| Folder sau fișier | Rol | Responsabil |
|---|---|---|
| `src/main.jsx`, `src/App.jsx`, `src/index.css` | Pornirea aplicației, rutarea (React Router) și stilurile de bază | Catalin |
| `src/app/` | Cadrul: sesiunea (`AuthProvider`), protecția paginilor (`RouteGuard`), antetul cu meniul (`Layout`), descoperirea paginilor (`featureRoutes.js`, `routing.js`), paginile 404 și „acces interzis”, `ErrorBoundary` | Catalin |
| `src/api/client.js` | Singurul client HTTP: `api(path, { method, body, signal })` și `ApiError`. Nu îl modifică nimeni | comun |
| `src/features/auth/`, `users/`, `review/` | Login, înregistrare, administrarea utilizatorilor, coada de revizuire a analizelor | Catalin |
| `src/features/datasets/` | Catalogul, explorarea cu paginare pe cursor, agregările cu grafic, exportul CSV, administrarea seturilor | Vali |
| `src/features/analyses/`, `src/compute/`, `src/workers/` | Analizele salvate; modulul de calcul și Web Worker-ul pentru pachetul WRK | Alexandru |
| `e2e/<zona>.spec.js` | Testele E2E (Playwright), câte un flux pentru fiecare zonă | fiecare pe al lui |

Fiecare zonă conține: `routes.jsx` (paginile ei), `api.js` (apelurile către server, prin `api()`), componentele paginilor, un fișier CSS cu clase prefixate (de exemplu `ds-` la datasets) și testele Vitest. Între zone nu există componente comune și nici importuri: puțină duplicare, în schimb nimeni nu așteaptă codul altcuiva.

### Cum se leagă paginile

```mermaid
flowchart LR
    zones["features/*/routes.jsx<br/>{ path, element, label, role, public }"]
    glob["featureRoutes.js<br/>import.meta.glob + collectRoutes"]
    menu["menuFor(routes, user)<br/>meniul din antet"]
    guard["RouteGuard<br/>accessFor(route, user)"]
    page["pagina zonei"]
    me["GET /api/auth/me"]
    zones --> glob
    glob --> menu
    glob --> guard
    me -->|"utilizatorul sau null"| guard
    guard -->|"show"| page
    guard -->|"login"| login["/login"]
    guard -->|"forbidden"| forbidden["acces interzis"]
```

- **Descoperirea.** `featureRoutes.js` găsește la build toate fișierele `features/*/routes.jsx` cu `import.meta.glob`. Fiecare exportă implicit un tablou `{ path, element, label?, role?, public? }`. O zonă nouă își adaugă paginile doar în fișierul ei, fără să modifice cadrul.
- **Validarea.** `collectRoutes` verifică fiecare pagină: adresa începe cu `/`, are `element`, iar rolul este cunoscut. Adresele `/` și `*` sunt rezervate cadrului, iar o adresă nu poate fi folosită de două zone. O pagină greșită se sare și apare în consolă, fără să oprească aplicația.
- **Meniul** conține doar paginile cu `label` pe care utilizatorul le poate deschide: întâi cele obișnuite, apoi cele de admin. Neautentificat, vede doar paginile publice (`/login`, `/register`).
- **Accesul.** `RouteGuard` trimite utilizatorul neautentificat la login, păstrând adresa cerută, și arată „acces interzis” pentru o pagină a altui rol. Adminul vede toate paginile. **Rolul din interfață decide doar ce se afișează.** Dreptul real îl verifică serverul la fiecare cerere, deci o pagină deschisă direct, prin adresă, primește tot 403 de la API.
- **Sesiunea.** Cookie-ul de sesiune este `httpOnly`, deci clientul nu îl poate citi. `AuthProvider` află utilizatorul curent cu `GET /api/auth/me`: 401 înseamnă neautentificat, orice altă eroare afișează „serverul nu răspunde”, cu buton de reîncercare.
- **Erorile de afișare.** `ErrorBoundary` învelește fiecare pagină: o eroare într-o zonă nu golește aplicația, iar meniul rămâne. Se resetează la schimbarea adresei.

### Reguli pentru paginile zonelor

- **Toate cererile trec prin `api()`**, care întoarce `data` din răspuns și transformă formatul comun de eroare în `ApiError` (cu `status`, `code`, `details`). Excepția este exportul CSV, al cărui răspuns nu este JSON. `features/datasets/api.js` îl cere cu `fetch` și citește eroarea în același format, ca un 502 să apară ca mesaj în pagină, nu ca fișier stricat.
- **Fiecare pagină are stări de încărcare, eroare și „niciun rezultat”.** Mesajele pornesc de la status: 401 cere autentificare, 403 spune că lipsește dreptul, iar la 409 și 502 mesajul depinde de operație.
- **Cererile vechi se anulează** cu `AbortController`. Un răspuns venit târziu, de exemplu după schimbarea filtrelor, nu suprascrie rezultatul curent.
- **Logica fără React se scrie separat** (de exemplu `features/datasets/query.js`: parametrii, paginarea cu cursor, formatarea sumelor) și se testează cu Vitest în Node. Fluxurile complete, prin browser, le acoperă testele E2E.
- **Sumele** vin în subunități întregi și se împart la 100 doar la afișare, cu codul monedei (`14.999,99 EUR`).
- **Responsivitate:** grile care se rearanjează pe ecran îngust, tabele cu derulare orizontală, iar meniul din antet se deschide dintr-un buton pe telefon.

### Dezvoltare și producție

| | Dezvoltare | Producție |
|---|---|---|
| Cine servește interfața | Vite (`npm run dev` în `client/`), pe portul 5173 | Express, din `client/dist` (`npm run build` în `client/`, apoi serverul cu `NODE_ENV=production`) |
| Cererile `/api` | Vite le trimite (proxy) la serverul Express, implicit pe portul 3000 | Același server Express |
| Origini | Una singură pentru browser, prin proxy | Una singură |

- **O singură origine** înseamnă că cookie-ul de sesiune (`SameSite=Strict`, iar în producție și `Secure`) funcționează fără CORS (`docs/security.md`).
- **În producție**, `server/src/middleware/serveClient.js` servește fișierele construite. Cele din `assets/` au hash în nume și se păstrează în cache un an, iar `index.html` nu se păstrează în cache, ca o versiune nouă să fie văzută imediat.
- **Rutarea SPA.** Orice cerere `GET` care nu este sub `/api` și nu cere un fișier primește `index.html`, iar rutarea o face React (de exemplu `/datasets/1`). `/api` răspunde mereu cu JSON, inclusiv la 404. Dacă interfața nu este construită, serverul nu pornește în producție și spune ce comandă lipsește.

### Limite

- Paginile din `datasets` folosesc linkuri obișnuite (`<a href>`) și își citesc id-ul din adresă, fără React Router, ca zona să nu depindă de cadru. Consecința: trecerea din catalog la un set reîncarcă aplicația, inclusiv verificarea sesiunii. Este rapid, dar nu păstrează starea între pagini.
- Testele unitare ale clientului nu randează componente React (rulează în Node, fără DOM). Interacțiunea din pagini este verificată de testele E2E.
- Biblioteca de grafice (Recharts) mărește pachetul JavaScript: Vite avertizează că fișierul principal trece de 500 kB. Încărcarea paginilor la cerere (`import()` dinamic) l-ar împărți.

## Schema bazei de date

SGBD: SQLite, accesat prin Sequelize. Toate cheile primare sunt `INTEGER PRIMARY KEY`.

### Diagrama entitate-relație

```mermaid
erDiagram
    users ||--o{ datasets : "creează"
    users ||--o{ analyses : "deține"
    users ||--o{ analysis_transitions : "execută"
    datasets ||--o{ records : "conține"
    datasets ||--o{ analyses : "este analizat în"
    analyses ||--o{ analysis_transitions : "are istoric"

    users {
        INTEGER id PK
        TEXT email UK
        TEXT passwordHash
        TEXT role "analyst | admin"
        TEXT createdAt
    }
    datasets {
        INTEGER id PK
        TEXT name UK
        TEXT description
        TEXT source
        TEXT currency "EUR | RON | USD | GBP"
        INTEGER rowCount
        INTEGER createdBy FK
    }
    records {
        INTEGER id PK
        INTEGER datasetId FK
        TEXT date "YYYY-MM-DD"
        TEXT region
        TEXT category
        TEXT product
        TEXT channel "online | store"
        INTEGER quantity
        INTEGER unitPriceCents
    }
    analyses {
        INTEGER id PK
        INTEGER ownerId FK
        INTEGER datasetId FK
        TEXT name
        TEXT config "JSON"
        TEXT status
        INTEGER version
    }
    analysis_transitions {
        INTEGER id PK
        INTEGER analysisId FK
        TEXT fromStatus
        TEXT toStatus
        INTEGER actorId FK
        TEXT comment
        TEXT createdAt
    }
    exchange_rates {
        INTEGER id PK
        TEXT base
        TEXT quote
        TEXT date
        REAL rate
    }
```

`exchange_rates` este un cache pentru API-ul extern și nu are chei străine.

### Definiția tabelelor

```sql
CREATE TABLE users (
  id           INTEGER PRIMARY KEY,
  email        TEXT NOT NULL COLLATE NOCASE UNIQUE,
  passwordHash TEXT NOT NULL,
  role         TEXT NOT NULL DEFAULT 'analyst' CHECK (role IN ('analyst', 'admin')),
  createdAt    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE datasets (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  description TEXT,
  source      TEXT,
  currency    TEXT NOT NULL CHECK (currency IN ('EUR', 'RON', 'USD', 'GBP')),
  rowCount    INTEGER NOT NULL DEFAULT 0 CHECK (rowCount >= 0),
  createdBy   INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT
);

CREATE TABLE records (
  id             INTEGER PRIMARY KEY,
  datasetId      INTEGER NOT NULL REFERENCES datasets (id) ON DELETE CASCADE,
  date           TEXT NOT NULL CHECK (date IS strftime('%Y-%m-%d', date, '+0 days')),
  region         TEXT NOT NULL,
  category       TEXT NOT NULL,
  product        TEXT NOT NULL,
  channel        TEXT NOT NULL CHECK (channel IN ('online', 'store')),
  quantity       INTEGER NOT NULL CHECK (typeof(quantity) = 'integer' AND quantity > 0),
  unitPriceCents INTEGER NOT NULL CHECK (typeof(unitPriceCents) = 'integer' AND unitPriceCents >= 0)
);

CREATE TABLE analyses (
  id        INTEGER PRIMARY KEY,
  ownerId   INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  datasetId INTEGER NOT NULL REFERENCES datasets (id) ON DELETE RESTRICT,
  name      TEXT NOT NULL,
  config    TEXT NOT NULL CHECK (json_valid(config)),
  status    TEXT NOT NULL DEFAULT 'DRAFT'
            CHECK (status IN ('DRAFT', 'SUBMITTED', 'PUBLISHED', 'REJECTED', 'ARCHIVED')),
  version   INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  UNIQUE (ownerId, name)
);

CREATE TABLE analysis_transitions (
  id         INTEGER PRIMARY KEY,
  analysisId INTEGER NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
  fromStatus TEXT NOT NULL
             CHECK (fromStatus IN ('DRAFT', 'SUBMITTED', 'PUBLISHED', 'REJECTED', 'ARCHIVED')),
  toStatus   TEXT NOT NULL
             CHECK (toStatus IN ('DRAFT', 'SUBMITTED', 'PUBLISHED', 'REJECTED', 'ARCHIVED')),
  actorId    INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  comment    TEXT,
  createdAt  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (toStatus <> 'REJECTED' OR length(trim(coalesce(comment, ''))) > 0)
);

CREATE TABLE exchange_rates (
  id    INTEGER PRIMARY KEY,
  base  TEXT NOT NULL,
  quote TEXT NOT NULL,
  date  TEXT NOT NULL CHECK (date IS strftime('%Y-%m-%d', date, '+0 days')),
  rate  REAL NOT NULL CHECK (rate > 0),
  UNIQUE (base, quote, date)
);
```

### Decizii

| Decizie | Motiv |
|---|---|
| Moneda este pe `datasets`, nu pe `records` | Toate rândurile unui set au aceeași monedă, deci `SUM` și `AVG` nu amestecă valute. Conversia se aplică o singură dată, pe rezultat. |
| Prețul este întreg, în subunități (`unitPriceCents`) | SQLite nu are tip zecimal exact. Sumele pe întregi sunt exacte, fără erori de rotunjire. API-ul și exportul împart la 100 doar la afișare. |
| Valoarea vânzării nu se stochează | Se calculează ca `quantity * unitPriceCents`, deci nu poate deveni inconsistentă. |
| Data este text `YYYY-MM-DD` | Ordinea alfabetică este și cea cronologică, deci filtrele pe perioadă pot folosi indexuri. |
| `datasets.rowCount` este stocat | Catalogul nu numără 100.000 de rânduri la fiecare afișare. Se actualizează în aceeași tranzacție cu inserarea sau ștergerea rândurilor. |

### Reguli la ștergere

- **Set de date cu analize atașate:** ștergerea este blocată (`RESTRICT`), iar API-ul răspunde cu 409.
- **Set de date fără analize:** se șterge împreună cu înregistrările lui (`CASCADE`).
- **Utilizator cu seturi de date, analize sau tranziții:** ștergerea este blocată (`RESTRICT`).
- **Analiză:** se șterge împreună cu istoricul ei (`CASCADE`). Stările în care ștergerea este permisă se verifică în serviciul de analize.

### Indexuri pentru `records`

Se adaugă în migrări separate, ca să putem măsura timpii înainte și după (pachetul DBP). Lista finală, după testul de încărcare din M3:

```sql
CREATE INDEX idx_records_dataset_date
  ON records (datasetId, date, id, region, category, product, channel, quantity, unitPriceCents);
CREATE INDEX idx_records_dataset_region_date
  ON records (datasetId, region, date, id, category, product, channel, quantity, unitPriceCents);
CREATE INDEX idx_records_dataset_category_date
  ON records (datasetId, category, date, id, region, product, channel, quantity, unitPriceCents);
```

- Coloanele până la `id` servesc filtrarea și ordonarea stabilă `ORDER BY date, id`.
- Coloanele de după `id` sunt toate celelalte coloane ale tabelei, deci fiecare index este acoperitor pentru orice interogare din API. Oricare index ar alege SQLite, filtrele, sortarea și agregarea se calculează din index, fără citiri din tabel.
- În M2, indexurile aveau doar o parte din coloane (`channel`, `quantity`, `unitPriceCents`). Testul de încărcare din M3 a arătat că filtrele pe `product` sau `channel` și grupările care nu se potrivesc cu indexul ales costau 450–560 ms, pentru că SQLite citea din tabel fiecare rând al setului. Migrarea `20261221120000-widen-records-indexes` le recreează cu toate coloanele.
- Costul: baza crește cu aproximativ 8 MB la 120.000 de rânduri, iar inserarea devine ceva mai lentă.

Alternativele, experimentele și măsurătorile sunt în [`packages/dbp.md`](packages/dbp.md) și în ADR 0001.

### Migrări

Ordinea impusă de cheile străine: `users` → `datasets` → `records` → `analyses` → `analysis_transitions`. `exchange_rates` și indexurile pot fi create oricând după tabelele lor.

Constrângerile `CHECK` se scriu cu SQL direct în migrare (`queryInterface.sequelize.query`), pentru că `createTable` din Sequelize nu le oferă ca opțiune.

## Contractul API

### Convenții

- Toate rutele încep cu `/api`. Cererile și răspunsurile sunt JSON, cu excepția exportului CSV.
- Răspuns cu succes: `{ "data": ... }`. Listele paginate au în plus `page`.
- Crearea răspunde cu 201, ștergerea cu 204 fără conținut, restul cu 200.
- Sumele sunt întregi, în subunități (`Cents`), însoțite de monedă.
- Parametrii necunoscuți sau invalizi produc 400; nu sunt ignorați.

Format unic de eroare:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Parametri invalizi",
    "details": [{ "field": "limit", "message": "Maximum 100" }]
  }
}
```

| Status | Cod | Când |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Intrare invalidă |
| 401 | `UNAUTHENTICATED` | Lipsește autentificarea sau a expirat |
| 403 | `FORBIDDEN` | Rolul sau proprietarul nu permite operația |
| 404 | `NOT_FOUND` | Resursa nu există |
| 409 | `CONFLICT` | Nume duplicat, tranziție nepermisă, versiune veche, ștergere blocată |
| 429 | `RATE_LIMITED` | Prea multe încercări de login |
| 500 | `INTERNAL_ERROR` | Eroare neașteptată, fără detalii interne în răspuns |
| 502 | `EXTERNAL_SERVICE_ERROR` | Serviciul de cursuri nu răspunde și nu există curs în cache |

### Lista de endpointuri

| Metodă și rută | Acces | Responsabil |
|---|---|---|
| `GET /api/health` | public | Catalin |
| `POST /api/auth/register` | public (creează doar `analyst`) | Catalin |
| `POST /api/auth/login`, `POST /api/auth/logout` | public | Catalin |
| `GET /api/auth/me` | autentificat | Catalin |
| `GET /api/users`, `PATCH /api/users/:id/role` | admin | Catalin |
| `GET /api/datasets`, `GET /api/datasets/:id` | autentificat | Vali |
| `POST /api/datasets`, `PATCH /api/datasets/:id`, `DELETE /api/datasets/:id` | admin | Vali |
| `GET /api/datasets/:id/records` | autentificat | Vali |
| `GET /api/datasets/:id/aggregate` | autentificat | Vali |
| `GET /api/datasets/:id/export.csv` | autentificat | Vali |
| `GET /api/analyses`, `POST /api/analyses` | autentificat | Alexandru |
| `GET /api/analyses/:id` | proprietar, admin; oricine autentificat dacă este `PUBLISHED` | Alexandru |
| `PATCH /api/analyses/:id`, `DELETE /api/analyses/:id` | proprietar, admin | Alexandru |
| `POST /api/analyses/:id/transitions` | după regulile tranziției | Alexandru |
| `GET /api/analyses/:id/history` | proprietar, admin | Alexandru |
| `GET /api/rates?base&quote&date` | autentificat | Alexandru |

### Seturi de date

Corpul pentru `POST`: `{ "name", "description", "source", "currency" }`, cu `name` și `currency` obligatorii. `PATCH` acceptă aceleași câmpuri, toate opționale.

- `rowCount` și `createdBy` sunt stabilite de server și nu se acceptă în cerere.
- `currency` nu se mai poate schimba dacă setul are înregistrări (409), pentru că ar schimba sensul sumelor.
- Un set creat prin API este gol. În M2, înregistrările se adaugă doar prin seed.

### Filtre comune

Se aplică identic la `records`, `aggregate` și `export.csv`. Filtrele se combină cu „și”.

| Parametru | Regulă |
|---|---|
| `dateFrom`, `dateTo` | `YYYY-MM-DD`, capete incluse, `dateFrom` ≤ `dateTo` |
| `region`, `category`, `product` | potrivire exactă |
| `channel` | `online` sau `store` |

### `GET /api/datasets/:id/records`

| Parametru | Valori | Implicit |
|---|---|---|
| `sort` | `date`, `quantity`, `unitPriceCents`; prefixul `-` înseamnă descrescător | `-date` |
| `limit` | 1–100 | 50 |
| `cursor` | valoarea `nextCursor` din răspunsul anterior | prima pagină |

```json
{
  "data": [
    {
      "id": 48213,
      "date": "2026-03-14",
      "region": "Nord",
      "category": "Electronice",
      "product": "Căști",
      "channel": "online",
      "quantity": 2,
      "unitPriceCents": 14999
    }
  ],
  "page": { "limit": 50, "nextCursor": "eyJ2Ijoi..." }
}
```

**Paginarea pe cursor.** Rezultatele se ordonează după coloana aleasă și apoi după `id`, în aceeași direcție. Pagina următoare începe strict după ultimul rând primit:

```sql
-- sort=-date
WHERE datasetId = :datasetId AND (date, id) < (:lastDate, :lastId)
ORDER BY date DESC, id DESC
LIMIT :limit + 1
```

- Rândul în plus arată dacă mai există o pagină. La final, `nextCursor` este `null`.
- Cursorul conține ultima valoare, ultimul `id`, sortarea și o amprentă a filtrelor. Dacă sortarea sau filtrele s-au schimbat, răspunsul este 400.
- **Garanție:** dacă datele nu se modifică în timpul parcurgerii, fiecare înregistrare apare exact o dată.
- Totalul nu este inclus, pentru că ar cere o numărare la fiecare pagină. Când este nevoie de el, se folosește `aggregate` cu `metric=count`.

### `GET /api/datasets/:id/aggregate`

| Parametru | Valori |
|---|---|
| `groupBy` (obligatoriu) | `none`, `month`, `region`, `category`, `channel` |
| `metric` (obligatoriu) | `revenue`, `avgRevenue`, `quantity`, `count` |

| Metrică | Definiție |
|---|---|
| `revenue` | `SUM(quantity * unitPriceCents)` |
| `avgRevenue` | valoarea medie a unei înregistrări, rotunjită la întreg |
| `quantity` | `SUM(quantity)` |
| `count` | `COUNT(*)` |

```json
{
  "data": {
    "groupBy": "month",
    "metric": "revenue",
    "currency": "EUR",
    "groups": [{ "key": "2026-01", "value": 18450320 }]
  }
}
```

Grupurile sunt ordonate crescător după `key`. Pentru `groupBy=none` există un singur grup, cu `key: null`. `currency` este `null` pentru `quantity` și `count`.

### `GET /api/datasets/:id/export.csv`

Acceptă filtrele comune, `sort` și, opțional, `currency` (EUR, RON, USD, GBP). Nu are limită de rânduri.

- Coloane: `id`, `date`, `region`, `category`, `product`, `channel`, `quantity`, `unitPrice`, `total`, `currency`.
- Dacă `currency` diferă de moneda setului, se adaugă `convertedTotal`, `convertedCurrency`, `rate` și `rateDate`. Sumele originale rămân în fișier, deci conversia poate fi verificată.
- Tot fișierul folosește un singur curs, cel mai recent disponibil. Fiecare total convertit se rotunjește la subunitate.
- Dacă serviciul extern nu răspunde, se folosește cursul din cache, iar `rateDate` arată cât de vechi este. Fără curs în cache, răspunsul este 502.
- Textele care încep cu `=`, `+`, `-` sau `@` sunt prefixate cu apostrof, ca programele de calcul tabelar să nu le execute ca formule.

### Cursuri valutare

`GET /api/rates?base&quote&date`: `base` și `quote` sunt `EUR`, `RON`, `USD` sau `GBP`; `date` (`YYYY-MM-DD`) este opțională și nu poate fi în viitor. Parametrii necunoscuți dau 400. Răspuns:

```json
{ "data": { "base": "EUR", "quote": "RON", "date": "2026-03-14", "rate": 4.97, "source": "live" } }
```

- `source`: `live` (cerut acum serviciului extern), `cache` (din `exchange_rates`) sau `stale-cache` (serviciul nu răspunde, iar `date` este data celui mai recent curs din cache, mai vechi sau egal cu cea cerută).
- Aceeași monedă la `base` și `quote` dă cursul 1, fără apel extern.
- Serviciul extern are timeout și un număr limitat de reîncercări (`RATES_*` în `.env`). Dacă nu răspunde și cache-ul nu are niciun curs, răspunsul este 502 `EXTERNAL_SERVICE_ERROR`, fără detalii interne.

### Analize

Corpul pentru `POST`: `{ "name", "datasetId", "config" }`. `config` folosește aceleași nume ca endpointul de agregare:

```json
{
  "filters": { "dateFrom": "2026-01-01", "region": "Nord" },
  "groupBy": "month",
  "metric": "revenue",
  "chartType": "bar"
}
```

- `groupBy`: `none`, `month`, `region`, `category` sau `channel`. `metric`: `revenue`, `avgRevenue`, `quantity` sau `count`. `chartType`: `bar`, `line` sau `pie`. Câmpurile necunoscute din `config` dau 400.
- `PATCH` este permis doar în starea `DRAFT` (altfel 409) și trimite `version`. `datasetId` nu se poate schimba.
- `DELETE` este permis doar în `DRAFT` sau `REJECTED` (altfel 409).
- Vizibilitate: proprietarul și adminul văd orice analiză a proprietarului. Ceilalți analiști văd doar analizele `PUBLISHED`. O analiză invizibilă răspunde 404, una vizibilă dar a altcuiva răspunde 403 la modificare.
- `GET /api/analyses` întoarce analizele proprii și pe cele `PUBLISHED` ale altora; adminul le vede pe toate. `GET /api/analyses/:id/history` este permis doar proprietarului și adminului.
- `POST /transitions` răspunde 200 cu analiza actualizată. Fiecare tranziție reușită adaugă un rând în `analysis_transitions`, în aceeași tranzacție.
- Corpul pentru `POST /transitions`: `{ "action", "version", "comment" }`. Dacă `version` nu mai este cea curentă, răspunsul este 409. Fiecare modificare reușită crește `version` cu 1.

| `action` | Tranziție | Cine |
|---|---|---|
| `submit` | `DRAFT` → `SUBMITTED` | proprietarul |
| `publish` | `SUBMITTED` → `PUBLISHED` | admin |
| `reject` | `SUBMITTED` → `REJECTED`, cu `comment` obligatoriu | admin |
| `revise` | `REJECTED` → `DRAFT` | proprietarul |
| `archive` | `PUBLISHED` → `ARCHIVED` | proprietarul sau admin |
