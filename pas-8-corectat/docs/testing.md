# Plan de teste

Status: M1 (plan) și M2 (stare reală a testelor). Valorile numerice din secțiunea „Starea la M2” se actualizează la fiecare predare.

## Principii

- Fiecare își scrie testele odată cu codul zonei lui, în `server/tests/<zonă>/`. Nu se lasă pentru final.
- Testele nu depind de internet, de ora curentă sau de ordinea de rulare. Baza de date este SQLite în memorie (`NODE_ENV=test`), iar serviciul extern de cursuri este înlocuit de un simulator local sau de un `fetch` simulat.
- Regulile de securitate și de business se testează **la nivelul serverului**: un test care trece prin interfață nu dovedește nimic despre drepturi.
- Un test existent nu se șterge și nu se slăbește ca să treacă codul. Dacă o regulă se schimbă, se schimbă întâi documentul din `docs/`, apoi testul, apoi codul.
- Constrângerile din schemă (`CHECK`, `UNIQUE`, chei străine) se testează direct pe baza de date, nu doar prin API, pentru că sunt ultima linie de apărare.

## Unelte

| Unealtă | Rol |
|---|---|
| Vitest | Rulează testele (module ES, fără configurare suplimentară) |
| Supertest | Cereri HTTP către aplicația Express, fără port deschis |
| `@vitest/coverage-v8` | Raportul de coverage |
| ESLint, Prettier | Verificare statică, rulate la fel ca testele înainte de PR |

Comenzi, din `server/`: `npm test`, `npm run coverage`, `npm run lint`, `npm run format:check`.

## Straturile de teste

| Strat | Ce verifică | Exemple din proiect |
|---|---|---|
| **Unitate** | Reguli pure, fără bază de date și fără HTTP | Mașina de stări (`stateMachine.test.js`), validarea configurației unei analize (`validation.test.js`, `input.test.js`), conversia în subunități (`convertCents`) |
| **Integrare, serviciu + bază de date** | Regula de business împreună cu persistența reală | `analyses/service.test.js`, `integrations/service.test.js` (cache) |
| **Integrare, schemă** | Migrările și constrângerile din baza de date | `analyses/migrations.test.js`: fiecare `CHECK`, `UNIQUE` și cheie străină se încalcă pe rând și trebuie respinsă |
| **Integrare, HTTP** | Ruta, statusul, formatul de eroare, drepturile | `analyses/routes.test.js`, `integrations/routes.test.js` |
| **Negativ** | Intrări greșite, drepturi lipsă, stări interzise | Vezi matricea de mai jos |
| **E2E** | Fluxul complet din browser | M3, odată cu frontendul. Nu se planifică la M2 |

## Matricea testelor negative

Pentru fiecare operație se testează cel puțin: lipsa autentificării (401), rolul greșit (403), obiectul altcuiva (404 sau 403), parametri greșiți (400), starea greșită (409).

| Operație | 400 | 401 | 403 | 404 | 409 |
|---|---|---|---|---|---|
| Creare analiză | nume gol, câmp necunoscut, configurație invalidă (cu detalii pe câmp) | fără utilizator | | set de date inexistent (validare) | nume duplicat pentru același proprietar |
| Citire analiză | id care nu e număr | fără utilizator | | inexistentă sau invizibilă | |
| Modificare | câmp necunoscut, `version` lipsă | fără utilizator | alt utilizator, analiză vizibilă (PUBLISHED) | invizibilă | `version` veche, stare diferită de DRAFT |
| Ștergere | | fără utilizator | | invizibilă | stare diferită de DRAFT sau REJECTED |
| Tranziție | acțiune necunoscută, comentariu lipsă la `reject` | fără utilizator | analist care publică sau respinge | invizibilă | tranziție imposibilă din starea curentă, `version` veche |
| Istoric | | fără utilizator | alt utilizator pe o analiză PUBLISHED | invizibilă | |
| Curs valutar | monedă, dată sau parametru necunoscut, dată în viitor | fără utilizator | | | |
| Curs valutar, serviciu extern căzut | | | | | 502 dacă și cache-ul e gol |

Criteriul de acceptare din fișa temei (analistul nu poate executa operațiile adminului, 403, testat automat) este acoperit pentru analize de testele `reject`/`publish` ca analist și pentru seturi de date și utilizatori de testele lui Vali și Catalin.

## Invariante și testele care le apără

| Invariantă | Unde se impune | Test |
|---|---|---|
| O analiză PUBLISHED sau ARCHIVED nu se mai modifică | Serviciul (`PATCH` doar în DRAFT, 409) | `service.test.js`, `routes.test.js`: editare și ștergere pe fiecare stare |
| Doar tranzițiile din tabelul de stări sunt posibile | `analysisStateMachine.js`, apoi `UPDATE ... WHERE status = <starea citită>` | `stateMachine.test.js`: tranzițiile valide, fiecare acțiune din fiecare stare greșită (409), drepturile (403) și acțiunile necunoscute (400) |
| Un dublu-click nu produce două tranziții | Câmpul `version`, actualizare condiționată | `routes.test.js` (a doua cerere cu aceeași versiune → 409), `service.test.js` (cursă simulată între citire și scriere) |
| Fiecare tranziție reușită lasă exact un rând în istoric, cu starea veche și cea nouă | Tranzacție: schimbarea stării și rândul din istoric se scriu împreună | `service.test.js`: istoricul rămâne neschimbat când tranziția pierde cursa |
| Respingerea are comentariu | Serviciul și `CHECK` în baza de date | `stateMachine.test.js`, `migrations.test.js` (testul s-a verificat scoțând constrângerea: pică) |
| `config` este JSON valid și `status` este o stare permisă | `CHECK` în schemă | `migrations.test.js` |
| Cursul valutar este pozitiv și unic pe (monedă de bază, monedă țintă, dată) | `CHECK` și `UNIQUE` în schemă | `analyses/migrations.test.js` (migrarea `exchange_rates`: `CHECK` și `UNIQUE`), `integrations/service.test.js` (un curs duplicat nu dă eroare) |
| O sumă convertită se rotunjește o singură dată, la subunitate | `convertCents` | `integrations/service.test.js` |
| Paginarea nu pierde și nu repetă înregistrări | `datasets` (Vali) | `tests/datasets/`, criteriile din `packages/dbp.md` |
| Calculele dau același rezultat în worker și pe firul principal | Frontend, M3 | Vezi scenariul WRK de mai jos |

**Limită cunoscută.** Baza de date din teste este în memorie și folosește o singură conexiune, deci nu putem lansa două cereri cu adevărat paralele. Cursa dintre citire și scriere este simulată (serviciul primește o copie veche a rândului), iar garanția reală vine din actualizarea condiționată `WHERE id AND version AND status`, care este atomică în SQLite. Concurența reală se poate verifica doar cu un fișier SQLite și mai multe procese, la testul de încărcare din M3.

## Scenariile pachetelor

### DBP (Vali)

Criteriile de acceptare sunt în `packages/dbp.md`. Testele automate acoperă paginarea completă pentru fiecare sortare, inclusiv cu multe valori egale, corectitudinea agregărilor pe un set mic calculat manual, `USING COVERING INDEX` și lipsa `USE TEMP B-TREE FOR ORDER BY` în planurile de execuție, plus memoria constantă la export.

### WRK (Alexandru, la M3)

Planul este în `packages/wrk.md`. Rezumat:

1. Funcțiile de calcul sunt într-un modul fără dependențe de browser, importat atât de worker, cât și de firul principal.
2. Un test Vitest rulează aceeași intrare prin ambele căi și compară rezultatele cu `toEqual`. Sumele sunt în subunități întregi, deci egalitatea este exactă.
3. Intrările de test includ setul gol, un rând, valori egale, sume mari (aproape de `Number.MAX_SAFE_INTEGER` împărțit la numărul de rânduri) și 100.000 de rânduri generate cu seed fix.
4. Un test în browser (E2E, M3) verifică faptul că interfața rămâne receptivă cât timp workerul calculează.

## Fluxurile de utilizator și testele lor

| Flux | Acoperire |
|---|---|
| F1. Explorarea unui set de date | `tests/datasets/` (Vali): filtre, sortare, paginare pe cursor, parametri invalizi |
| F2. Analiză salvată, trimisă, publicată sau respinsă | `analyses/routes.test.js`: fluxul submit → publish → archive cu istoric, respingere cu comentariu, revizuire, 403 pentru analist, 409 pentru stare greșită |
| F3. Admin: catalog și utilizatori | `tests/datasets/` și `tests/auth/` (Vali, Catalin): același apel ca analist → 403 |
| F4. Export în altă monedă | `integrations/service.test.js` (curs, cache, rotunjire, eroare 502 când serviciul e căzut și cache-ul gol) și `tests/datasets/` (export). Garanția „niciodată o sumă greșită” se verifică la integrare |

## Scenariile simulatorului extern

Rulează fără internet, cu simulatorul local pornit pe un port liber (`simulator.test.js`) sau cu un `fetch` simulat (`client.test.js`, `service.test.js`).

| Scenariu | Comportament verificat |
|---|---|
| Timeout | Clientul renunță după `RATES_TIMEOUT_MS`, reîncearcă de cel mult `RATES_RETRIES` ori, apoi 502 |
| Eroare 500 | La fel; numărul de cereri primite de simulator este exact `1 + RATES_RETRIES` |
| Limită de cereri (429) | Se reîncearcă, apoi 502 |
| Răspuns duplicat | Cursul identic scris de două ori nu dă eroare și rămâne un singur rând în cache |
| Răspuns stricat | Corp fără curs, curs negativ, zero sau text → 502, nimic nu ajunge în cache |
| Cerere greșită (4xx) | Nu se reîncearcă |
| Serviciu căzut, cache cu un curs mai vechi | Răspuns marcat `stale-cache`, niciodată un curs mai nou decât data cerută |
| Serviciu căzut, cache gol | 502 `EXTERNAL_SERVICE_ERROR`, fără detalii interne în răspuns |

## Praguri de coverage

Propuneri, de confirmat cu Catalin (care deține `vitest.config.js`):

| Zonă | Statements | Branches |
|---|---|---|
| Global | ≥ 80% | ≥ 70% |
| Reguli de business și permisiuni (`analysisStateMachine.js`, `analysisValidation.js`, `analysisService.js`, `ratesService.js`) | ≥ 90% | ≥ 85% |

Coverage-ul nu este scop în sine: o linie atinsă de un test fără aserțiuni nu dovedește nimic. De aceea, la testele de schemă am verificat prin mutație că ele pică atunci când constrângerea este scoasă, iar la client am schimbat temporar limita de reîncercări și ordinea cache-ului și am confirmat că testele pică (15, respectiv 1).

Excluderi de adăugat în configurație: `src/modules/integrations/simulatorServer.js`, care doar pornește simulatorul pe un port (la fel ca `src/server.js`).

## Starea la M2

Rulat pe Node 22 în mediul de dezvoltare, nu pe Node 26 LTS cerut de proiect. Se repetă pe Node 26 înainte de predare.

| Zonă | Fișier de teste | Teste |
|---|---|---|
| analyses | `stateMachine.test.js` | 73 |
| analyses | `validation.test.js` | 67 |
| analyses | `input.test.js` | 51 |
| analyses | `migrations.test.js` | 37 |
| analyses | `service.test.js` | 72 |
| analyses | `routes.test.js` | 36 |
| integrations | `service.test.js` | 37 |
| integrations | `client.test.js` | 19 |
| integrations | `config.test.js` | 11 |
| integrations | `simulator.test.js` | 10 |
| integrations | `routes.test.js` | 9 |
| core (Catalin) | `errorHandler`, `health`, `migrations` | 14 |
| **Total (fără testele lui Vali)** | | **436** |

Coverage pe ramura lui Alexandru, cu `core` inclus: 95,7% statements, 93,1% branches. În `modules/analyses`: 98,7% și 97,3%. În `modules/integrations`: 92,5% și 92,1%, fără `simulatorServer.js`, neacoperit intenționat.

## Ce nu acoperim la M2

- Autentificarea reală: până la `requireAuth` al lui Catalin, rutele folosesc un `req.user` simulat în teste. La integrare se adaugă teste care trec prin cookie sau token reale.
- Interfața și E2E.
- Serviciul Frankfurter real: clientul a fost scris după documentația publică, dar testele nu apelează internetul. Se face o verificare manuală, într-un singur pas, înainte de demonstrație.
- Încărcarea cu utilizatori simultani: la M3, vezi `capacity.md`.
