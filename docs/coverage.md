# Coverage

Raportul inițial de coverage pentru codul backend (M2): ce se măsoară, ce e exclus și de ce,
pragurile, rezultatele și zonele insuficient testate.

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
- Dacă un fișier de test nu se poate încărca, Vitest nu mai afișează raportul. Pentru un raport
  parțial pe modulele care rulează, se exclude temporar folderul cu probleme, de exemplu:
  `npx vitest run --coverage --exclude "tests/analyses/**"`.

## Ce se măsoară

Tot codul aplicației din `server/src/`, inclusiv fișierele pe care niciun test nu le încarcă:
acestea apar cu 0%, ca lipsurile să fie vizibile, nu ascunse.

### Excluderi

| Exclus                        | Motiv                                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/server.js`               | Doar pornește procesul HTTP și îl oprește la Ctrl+C. Toată logica (rute, middleware, erori) e în `src/app.js`, care e testat prin Supertest fără să deschidă port. |
| `src/config/sequelize-cli.js` | Configurație citită doar de `sequelize-cli`; conține numai setările din `env.js`, care e testat.                                                                   |
| `migrations/`                 | Migrări (excludere permisă explicit de specificație). Migrarea `users` e totuși verificată de `tests/core/migrations.test.js`.                                     |
| `seeders/`                    | Date de test pentru dezvoltare, nu cod al aplicației.                                                                                                              |
| `tests/`, `node_modules/`     | Testele înseși și dependențele.                                                                                                                                    |

## Praguri

Specificația propune **70% statement** și **60% branch** pentru codul backend scris de echipă.

- **Acum (M2)**, pragurile se verifică automat pe codul comun (`app.js`, `config/`,
  `middleware/`, `utils/`) și pe modulele care au testele integrate în `main`: `auth`, `users`,
  `health`. Dacă acoperirea lor scade sub prag, `npm run coverage` se termină cu eroare.
- **La M3**, pragul se activează pentru tot backendul (cheile `statements` și `branches` de la
  rădăcina `thresholds` din `vitest.config.js`), după ce toate modulele au testele în `main`.
  Activarea acum ar face ca `npm run coverage` să pice pentru toată echipa din cauza modulelor
  încă neterminate.

## Rezultate inițiale (19 decembrie 2026)

Măsurate pe `main` la commit-ul `c8341eb` plus testele din acest raport: **107 teste**, toate
trec. Cele două fișiere de test ale modulului `analyses` nu se pot încărca momentan (vezi mai
jos), deci au fost excluse din rulare.

| Zonă                    | Statement           | Branch             | Teste                                         |
| ----------------------- | ------------------- | ------------------ | --------------------------------------------- |
| `src/app.js`            | 100% (12/12)        | —                  | prin testele de API                           |
| `src/config/`           | 100% (37/37)        | 100% (34/34)       | `tests/core/env.test.js`                      |
| `src/middleware/`       | 100% (41/41)        | 100% (27/27)       | `tests/core/`, `tests/auth/`                  |
| `src/utils/`            | 100% (11/11)        | 100% (6/6)         | `tests/core/`, `tests/auth/unit.test.js`      |
| `src/modules/health/`   | 100% (6/6)          | —                  | `tests/core/health.test.js`                   |
| `src/modules/auth/`     | 100% (59/59)        | 93,3% (14/15)      | `tests/auth/`                                 |
| `src/modules/users/`    | 100% (24/24)        | 100% (8/8)         | `tests/users/`, `tests/auth/negative.test.js` |
| `src/modules/analyses/` | 0% (0/114)          | 0% (0/63)          | scrise, dar nu se pot încărca (vezi lacuna 1) |
| **Total backend**       | **62,5% (190/304)** | **58,2% (89/153)** |                                               |

Pe zonele cu teste integrate, pragurile sunt depășite cu mult. Totalul e sub prag doar din
cauza modulului `analyses`, care contează cu 0% până când testele lui pot rula.

Ramura neacoperită din `auth`: în `auth.service.js`, combinația „utilizator inexistent și
parolă peste 72 de octeți” în aceeași cerere. Rezultatul e oricum 401, ca la orice email
inexistent.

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

## Zone insuficient testate și riscuri

| #   | Zonă                                           | Situație                                                                                                                                                 | Risc                                                                                                                        |
| --- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Modulul `analyses`                             | Testele există (`tests/analyses/`), dar nu se încarcă: `analysisInput.js` importă `./analysisValidation.js`, care lipsește din `main`.                   | Invariantele I1 (analiză publicată nemodificabilă) și I5 (o tranziție o singură dată) nu sunt verificate automat în `main`. |
| 2   | Modulul `datasets` (listare, agregări, export) | Încă nu e în `main`.                                                                                                                                     | Invarianta I2 (paginarea nu pierde și nu repetă rânduri) și fluxurile F1, F3 (catalog), F4 nu au teste.                     |
| 3   | Integrarea cu serviciul de cursuri             | Încă nu e în `main`.                                                                                                                                     | Comportamentul la timeout, 500, 429 și curs lipsă (F4.3) nu e verificat.                                                    |
| 4   | Rutele modulelor fără autentificare legată     | `requireAuth`, `requireRole` și `assertOwnerOrAdmin` sunt testate, dar rutele `analyses` și `datasets` încă nu le folosesc.                              | Până la legare, permisiunile pe aceste rute nu sunt verificate cap-coadă (401/403/404).                                     |
| 5   | Limitarea încercărilor de login                | Testată în proces, cu memorie proprie pentru fiecare aplicație din teste.                                                                                | Nu e verificată după repornirea serverului sau în spatele unui proxy, unde toți utilizatorii au aceeași adresă IP.          |
| 6   | Durata egală la login (F5.4)                   | Testul verifică structura (exact o comparație bcrypt pe fiecare cale), nu durata. Durata a fost măsurată manual pe serverul real: 222 ms față de 219 ms. | O schimbare viitoare care adaugă muncă doar pe o cale nu ar fi prinsă automat.                                              |
| 7   | Seed-ul cu utilizatori de test                 | Exclus din coverage; verificat manual (rulat de două ori, fără duplicate).                                                                               | Mic: e folosit doar în dezvoltare și refuză să ruleze în producție.                                                         |
| 8   | `server.js`                                    | Exclus; oprirea la Ctrl+C a fost verificată manual.                                                                                                      | Mic: nu conține logică de business.                                                                                         |

## Cum se actualizează

La fiecare modul nou integrat în `main`:

1. Se rulează `npm run coverage` și se actualizează tabelul de rezultate.
2. Se adaugă modulul la pragurile din `vitest.config.js`, odată ce testele lui trec.
3. Se scoate din tabelul de lacune ce a fost acoperit.
