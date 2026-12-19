# Analiză interactivă de date

Proiect de echipă la Tehnologii Web (ASE, CSIE), tema 8. Utilizatorii explorează seturi mari de date (vânzări retail sintetice, minimum 100.000 de rânduri), calculează indicatori, salvează analize și exportă rezultate.

Pachete arhitecturale obligatorii:
- **DBP**: interogări pe volum mare (indexuri, query plan, paginare corectă, timpi înainte/după). Scenariul pentru M2.
- **WRK**: calcule costisitoare în Web Worker. Se implementează la M3.

## Stack

- JavaScript cu module ES. **Fără TypeScript.**
- Backend: Node.js LTS, Express, Sequelize, SQLite.
- Frontend: React + Vite.
- Teste: Vitest + Supertest.
- O bibliotecă nouă se adaugă doar cu motiv clar și după ce întrebi.

Comenzile disponibile sunt în `package.json`. Verifică acolo, nu presupune că un script există.

## Cine lucrează unde

| Persoană | Foldere |
|---|---|
| Catalin | `server/src/app.js`, `server/src/config/`, `server/src/middleware/`, `server/src/modules/auth/`, `server/src/modules/users/`, `server/tests/auth/` |
| Vali | `server/src/modules/datasets/`, `server/src/seed/`, `server/scripts/bench/`, `server/tests/datasets/`, `docs/architecture.md`, `docs/packages/dbp.md` |
| Green | `server/src/modules/analyses/`, `server/src/modules/integrations/`, `server/tests/analyses/`, `server/tests/integrations/`, `client/`, `docs/testing.md`, `docs/capacity.md`, `docs/packages/wrk.md`, `docs/ai-usage.md` |

- Dacă nu e clar cu cine lucrezi, întreabă.
- Nu modifica fișiere din zona altcuiva fără să întrebi. Dacă e nevoie de o schimbare acolo, descrie-o.
- Fișierele comune (`app.js`, `package.json`, configurări) se schimbă minimal, în PR separat.

## Reguli care nu se încalcă

- Schema din `docs/architecture.md` este sursa de adevăr. Dacă e nevoie de o schimbare, propune-o și actualizează documentul înainte de cod.
- Paginarea și filtrarea nu pierd și nu repetă înregistrări: ordonare stabilă, cu `id` ca departajare.
- Nu se încarcă toate înregistrările în memorie. Agregările se fac în SQL, iar exportul CSV în streaming.
- Banii sunt numere întregi, în subunități (`unitPriceCents`). Moneda este pe `datasets`.
- O analiză `PUBLISHED` sau `ARCHIVED` nu mai poate fi modificată. Regula se aplică pe server, nu doar în interfață.
- Calculele dau același rezultat în worker și pe firul principal.

## API și securitate

- Format unic de eroare: `{ "error": { "code", "message", "details" } }`, cu statusurile și codurile din `docs/architecture.md`.
- Roluri: `analyst` și `admin`. Drepturile se verifică pe server, pentru fiecare operație și fiecare obiect.
- Orice intrare se validează pe server. Interogările sunt parametrizate; nu concatena valori în SQL. Coloanele de sortare și grupare vin dintr-o listă permisă.
- Fără parole, tokenuri sau `passwordHash` în răspunsuri ori loguri.
- Secretele stau în `.env`, care nu se urcă. `.env.example` nu conține chei reale.

## Teste

- Testele se scriu odată cu codul, inclusiv cazurile negative: intrări invalide, 401, 403, 409.
- Praguri propuse pentru backend: minimum 70% statement și 60% branch coverage.
- Rulează testele înainte să spui că o sarcină e gata. Nu slăbi și nu șterge un test doar ca să treacă.

## Cum lucrăm

- Fiecare trebuie să-și poată explica codul la susținere. Lucrează în pași mici, explică deciziile importante și preferă soluția simplă.
- Pentru o schimbare mai mare, prezintă întâi un plan scurt și așteaptă acordul.
- Nu lucra direct pe `main`. Branch-uri de forma `feat/vali-seed`, integrate prin PR revizuit de un coleg.
- Commit-uri mici, de forma `feat(datasets): paginare cu cursor`. Fă commit sau push doar când ți se cere.
- Dacă apare un defect interesant în codul propus de AI, semnalează-l: poate deveni cazul tehnic al persoanei din `docs/ai-usage.md`.
