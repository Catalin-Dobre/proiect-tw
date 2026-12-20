# Coverage

Raportul de coverage pentru codul backend (M2): ce se măsoară, ce e exclus și de ce, pragurile,
rezultatele și zonele insuficient testate.

## Cum se generează

Din folderul `server/`:

```bash
npm run coverage
```

- Rezultatul apare în terminal, în `server/coverage/index.html` (raport navigabil, linie cu
  linie) și în `server/coverage/coverage-summary.json`.
- Instrument: Vitest cu `@vitest/coverage-v8`. Se raportează **statement coverage** și
  **branch coverage** (plus funcții și linii).
- Configurația este în `server/vitest.config.js`.
- Dacă un fișier de test nu se poate încărca (de exemplu, importă un fișier care lipsește),
  Vitest nu mai afișează raportul. Pentru un raport parțial, se exclude temporar folderul cu
  probleme: `npx vitest run --coverage --exclude "tests/<zona>/**"`.

## Ce se măsoară

Tot codul aplicației din `server/src/`, inclusiv fișierele pe care niciun test nu le încarcă:
acestea apar cu 0%, ca lipsurile să fie vizibile, nu ascunse.

Raportul acoperă doar backendul. Frontendul (`client/`) are testele lui, rulate separat, și nu
intră în aceste cifre.

### Excluderi

| Exclus                                        | Motiv                                                                                                                                                                         |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/server.js`                               | Doar pornește procesul HTTP și îl oprește la Ctrl+C. Toată logica (rute, middleware, erori) e în `src/app.js`, care e testat prin Supertest fără să deschidă port.            |
| `src/config/sequelize-cli.js`                 | Configurație citită doar de `sequelize-cli`; conține numai setările din `env.js`, care e testat.                                                                              |
| `src/modules/integrations/simulatorServer.js` | Doar pornește simulatorul de cursuri pe un port, pentru dezvoltare. Simulatorul însuși (`rateSimulator.js`) e testat prin HTTP în `tests/integrations/simulator.test.js`.     |
| `migrations/`                                 | Migrări (excludere permisă explicit de specificație). Sunt totuși verificate de `tests/core/migrations.test.js` și `tests/analyses/migrations.test.js`.                       |
| `seeders/`                                    | Date de test pentru dezvoltare. Seed-ul seturilor de date doar apelează codul din `src/seed/`, care e măsurat și testat (`tests/datasets/seed.test.js`, `generator.test.js`). |
| `tests/`, `node_modules/`                     | Testele înseși și dependențele.                                                                                                                                               |

## Praguri

Specificația propune **70% statement** și **60% branch** pentru codul backend scris de echipă.

Din 20 decembrie 2026, când toate modulele au ajuns în `main` cu testele lor, pragul se verifică
automat:

- pe **tot backendul**;
- **separat pe fiecare zonă**: codul comun (`app.js`, `config/`, `middleware/`, `utils/`),
  `auth` + `users` + `health`, `analyses`, `datasets`, `integrations`, `seed`. Astfel, un modul
  slab testat nu poate fi ascuns de media celorlalte.

Dacă oricare scade sub prag, `npm run coverage` se termină cu eroare.

## Rezultate (20 decembrie 2026)

Măsurate pe `main` la commit-ul `7fa8cbb`: **716 teste în 30 de fișiere**, toate trec.

| Zonă                        | Statement           | Branch              | Teste                                              |
| --------------------------- | ------------------- | ------------------- | -------------------------------------------------- |
| `src/app.js`                | 100% (15/15)        | —                   | prin testele de API                                |
| `src/config/`               | 100% (37/37)        | 100% (34/34)        | `tests/core/env.test.js`                           |
| `src/middleware/`           | 100% (41/41)        | 100% (27/27)        | `tests/core/`, `tests/auth/`                       |
| `src/utils/`                | 100% (11/11)        | 100% (6/6)          | `tests/core/`, `tests/auth/unit.test.js`           |
| `src/modules/health/`       | 100% (6/6)          | —                   | `tests/core/health.test.js`                        |
| `src/modules/auth/`         | 100% (59/59)        | 93,3% (14/15)       | `tests/auth/`                                      |
| `src/modules/users/`        | 100% (24/24)        | 100% (8/8)          | `tests/users/`, `tests/auth/negative.test.js`      |
| `src/modules/analyses/`     | 98,7% (226/229)     | 97,3% (144/148)     | `tests/analyses/`                                  |
| `src/modules/datasets/`     | 96,6% (229/237)     | 93,1% (94/101)      | `tests/datasets/`                                  |
| `src/modules/integrations/` | 96,1% (149/155)     | 96,7% (119/123)     | `tests/integrations/`                              |
| `src/seed/`                 | 100% (65/65)        | 100% (25/25)        | `tests/datasets/seed.test.js`, `generator.test.js` |
| **Total backend**           | **98,1% (862/879)** | **96,7% (471/487)** |                                                    |

Funcții: 97,9% (189/193). Linii: 98,5% (784/796).

### Ce a rămas neacoperit

17 instrucțiuni și 16 ramuri, în 8 fișiere:

| Fișier                                      | Instrucțiuni | Ramuri |
| ------------------------------------------- | ------------ | ------ |
| `modules/datasets/datasets.routes.js`       | 4            | 3      |
| `modules/datasets/datasets.service.js`      | 4            | 4      |
| `modules/integrations/frankfurterClient.js` | 3            | 1      |
| `modules/integrations/rateSimulator.js`     | 2            | 2      |
| `modules/analyses/analysisService.js`       | 2            | 2      |
| `modules/analyses/analysisInput.js`         | 1            | 2      |
| `modules/integrations/ratesService.js`      | 1            | 1      |
| `modules/auth/auth.service.js`              | 0            | 1      |

Ramura din `auth.service.js` este combinația „utilizator inexistent și parolă peste 72 de octeți”
în aceeași cerere. Rezultatul e oricum 401, ca la orice email inexistent. Liniile exacte pentru
celelalte se văd în `server/coverage/index.html`.

### Evoluție

| Moment                 | Teste | Statement | Branch | Ce s-a schimbat                                                           |
| ---------------------- | ----- | --------- | ------ | ------------------------------------------------------------------------- |
| 19 decembrie           | 107   | 62,5%     | 58,2%  | `analyses` la 0%: testele nu se încărcau (lipsea `analysisValidation.js`) |
| 20 decembrie, la prânz | 278   | 79,9%     | 74,6%  | `datasets` integrat; `analyses` tot la 0%                                 |
| 20 decembrie, seara    | 716   | 98,1%     | 96,7%  | `analyses` și `integrations` integrate; pragul activat pe tot backendul   |

### Coverage nu înseamnă corectitudine

Un procent mare arată doar că liniile au rulat, nu că testele ar observa o greșeală. Pentru
regulile de securitate din `auth` am verificat și asta: am scos pe rând din cod trei reguli și
am urmărit dacă pică vreun test.

| Regulă scoasă din cod                                              | Prinsă de teste?                               |
| ------------------------------------------------------------------ | ---------------------------------------------- |
| Respingerea parolelor peste 72 de octeți la login                  | da                                             |
| Citirea rolului din baza de date la fiecare cerere                 | da (2 teste)                                   |
| Comparația bcrypt pentru emailuri inexistente (durata egală, F5.4) | inițial **nu**; după un test nou, da (2 teste) |

Detaliile despre ultima regulă sunt în [`security.md`](security.md), secțiunea „Parole”.

Pe lângă teste, fluxurile principale au fost verificate și pe serverul real, cu baza populată
de seed (20 decembrie 2026):

- fără sesiune, `/api/analyses` și `/api/rates` răspund 401;
- o analiză în `DRAFT` nu e vizibilă altui analist (404), iar după publicare este (200);
- editarea cu o versiune veche, a doua trimitere și editarea după trimitere răspund 409;
- un analist nu poate publica (403), adminul poate;
- o analiză publicată nu se poate șterge (409), nici un set de date folosit de o analiză (409);
- istoricul arată `DRAFT → SUBMITTED → PUBLISHED`;
- exportul CSV în RON întoarce toate cele 100.000 de rânduri, cu cursul de la serviciul real.

## Zone insuficient testate și riscuri

| #   | Zonă                                           | Situație                                                                                                                                                                                        | Risc                                                                                                               |
| --- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1   | Modulul `analyses`                             | **Rezolvat (20 decembrie 2026).** Modulul e în `main`, cu testele lui (`tests/analyses/`), inclusiv teste prin aplicația reală (`app.api.test.js`).                                             | Acoperit: 98,7% statement, 97,3% branch.                                                                           |
| 2   | Modulul `datasets` (listare, agregări, export) | **Rezolvat.** Modulul e în `main`, cu testele lui (`tests/datasets/`).                                                                                                                          | Acoperit: 96,6% statement, 93,1% branch.                                                                           |
| 3   | Integrarea cu serviciul de cursuri             | **Rezolvat.** Modulul `integrations` e în `main`; timeout, 500, 429, curs lipsă și cache sunt testate cu simulatorul local, inclusiv prin aplicație (F4.3).                                     | Serviciul Frankfurter real nu e verificat automat (testele rulează fără internet); verificat manual: răspunde.     |
| 4   | Rutele modulelor fără autentificare legată     | **Rezolvat.** `/api/analyses` și `/api/rates` sunt montate cu `requireAuth`; 401/403/404 sunt verificate cap-coadă în `tests/analyses/app.api.test.js` și `tests/integrations/app.api.test.js`. | Acoperit.                                                                                                          |
| 5   | Limitarea încercărilor de login                | Testată în proces, cu memorie proprie pentru fiecare aplicație din teste.                                                                                                                       | Nu e verificată după repornirea serverului sau în spatele unui proxy, unde toți utilizatorii au aceeași adresă IP. |
| 6   | Durata egală la login (F5.4)                   | Testul verifică structura (exact o comparație bcrypt pe fiecare cale), nu durata. Durata a fost măsurată manual pe serverul real: 222 ms față de 219 ms.                                        | O schimbare viitoare care adaugă muncă doar pe o cale nu ar fi prinsă automat.                                     |
| 7   | Frontendul (`client/`)                         | Are deocamdată doar testele clientului API (`client/src/api/client.test.js`) și nu intră în acest raport.                                                                                       | Interfața se verifică la M3, când e construită.                                                                    |
| 8   | `server.js`                                    | Exclus; oprirea la Ctrl+C a fost verificată manual.                                                                                                                                             | Mic: nu conține logică de business.                                                                                |
| 9   | Seed-ul cu utilizatori de test                 | Exclus (e în `seeders/`, nu în `src/seed/`); verificat manual: rulat de două ori, fără duplicate.                                                                                               | Mic: e folosit doar în dezvoltare și refuză să ruleze în producție.                                                |

## Cum se actualizează

La fiecare modul nou integrat în `main`:

1. Se rulează `npm run coverage` și se actualizează tabelul de rezultate și evoluția.
2. Se adaugă zona nouă la pragurile din `vitest.config.js`, ca să fie verificată separat.
3. Se scoate din tabelul de lacune ce a fost acoperit și se adaugă ce e nou.
