# ADR 0001: Indexuri acoperitoare și paginare cu cursor pentru `records`

- **Status:** acceptat (M2), revizuit în M3: indexurile au acum toate coloanele (vezi „Revizuirea din M3”)
- **Pachet:** DBP — interogări și volum de date
- **Responsabil:** Vali
- **Detalii:** [`docs/packages/dbp.md`](../packages/dbp.md); măsurătorile în [`server/scripts/bench/results/dbp-latest.md`](../../server/scripts/bench/results/dbp-latest.md)

## Problema

Un set de date are cel puțin 100.000 de vânzări. Utilizatorul le filtrează, le sortează, le parcurge pe pagini, le agregă și le exportă. Fără indexuri, fiecare cerere citește tot tabelul și sortează rezultatul. Paginarea cu offset poate pierde sau repeta rânduri dacă datele se schimbă între cereri. Obiectivele propuse sunt p95 sub 500 ms la listare și sub 1 s la agregare (`docs/capacity.md`), iar invarianta I2 cere ca paginarea să nu piardă și să nu repete înregistrări.

## Alternative

| Decizie | Variante analizate |
|---|---|
| Indexuri | fără indexuri; index simplu pe `datasetId`; indexuri compuse; indexuri compuse **acoperitoare** |
| Paginare | offset (`LIMIT … OFFSET …`); **cursor / keyset** (`WHERE (date, id) < (…)`) |
| Agregare | **`GROUP BY` în SQL**; în JavaScript pe server; tabele cu totaluri precalculate |
| Export | o singură interogare cu toate rândurile; **citire în loturi, cu același cursor, scrise pe rând în răspuns** |
| Date asociate | eager loading; interogări separate; **fără date asociate în listare** |

Avantajele și dezavantajele fiecărei variante sunt în `docs/packages/dbp.md`, secțiunea „Alternative”.

## Decizia

1. **Trei indexuri compuse acoperitoare** pe `records`, în migrări separate. În M2 (`server/migrations/20261219100200-add-records-indexes.js`):
   - `(datasetId, date, id, channel, quantity, unitPriceCents)`
   - `(datasetId, region, date, id, quantity, unitPriceCents)`
   - `(datasetId, category, date, id, quantity, unitPriceCents)`

   Coloanele până la `id` servesc filtrarea și ordinea stabilă. Cele de după `id` permit calculul agregărilor doar din index. **În M3** (`20261221120000-widen-records-indexes.js`) fiecare index a primit toate celelalte coloane ale tabelei; motivul este în „Revizuirea din M3”.
2. **Paginare cu cursor**, ordonată după (coloana de sortare, `id`), în aceeași direcție. Cursorul conține ultima valoare, ultimul `id`, sortarea și o amprentă SHA-256 a filtrelor. Un cursor folosit cu alte filtre sau cu altă sortare dă 400, nu o pagină greșită. Rândul în plus (`LIMIT n + 1`) arată dacă mai urmează o pagină, fără o numărare separată.
3. **Agregarea în SQL** (`GROUP BY`), cu expresiile pentru grupare și metrică luate dintr-o listă fixă, nu din cerere.
4. **Exportul citește în loturi de 1.000**, cu aceeași interogare ca listarea, și scrie fiecare lot în răspuns, cu backpressure (`drain`).
5. **Un singur constructor de `WHERE`** (`datasetFilters.js`) pentru listare, agregare și export, cu valori parametrizate. Exportul conține astfel exact rândurile pe care le vede utilizatorul.
6. **Fără date asociate în listare:** catalogul întoarce `createdBy` ca id, deci nu apare problema N+1. Înregistrările nu se încarcă niciodată prin `include` pe un set de date.
7. **Fără index pentru sortarea după `quantity` sau `unitPriceCents`**, cât timp măsurătorile rămân sub obiectiv.

## Experimentul și testele

**Experimentul preliminar (M1)**, pe SQLite din Python, a comparat cele patru variante de indexuri. Indexurile compuse simple accelerau listarea, dar încetineau agregările pe tot setul (de la 59 la 139 ms): SQLite găsea rândurile în index, apoi căuta în tabel cantitatea și prețul fiecăruia. Variantele acoperitoare au eliminat aceste căutări.

**Benchmark-ul M2** (`node --expose-gc server/scripts/bench/dbp.js`) rulează Q1–Q6 prin serviciul aplicației, pe o bază recreată de fiecare dată cu seed fix, întâi fără indexuri, apoi cu ele. Rezultatele (p50), pe un AMD Ryzen 5 7535HS cu Node 26.13 și SQLite 3.52:

| | Fără indexuri | Cu indexuri |
|---|---:|---:|
| Q1–Q3 listare (inclusiv pagina de după 90.000 de rânduri) | 15–21 ms | ~1 ms |
| Q4 sortare după cantitate | 19 ms | 16 ms |
| Q5 valoare pe lună | 61 ms | 47 ms |
| Q6 valoare pe regiune | 48 ms | 16 ms |
| Dimensiunea bazei | 6,8 MB | 19,9 MB |
| Memoria reținută la exportul a 100.000 de rânduri | — | 0,27 MB |

Planurile de execuție confirmă alegerea: Q1–Q3 folosesc indexul, fără `USE TEMP B-TREE FOR ORDER BY`, iar Q5 și Q6 folosesc `COVERING INDEX`. Scriptul verifică automat criteriile de acceptare și iese cu cod 1 dacă unul pică.

**Testele automate** (`server/tests/datasets/`, 171 de teste):

- Paginarea se parcurge până la capăt pentru 6 sortări × 4 combinații de filtre, pe date cu sute de valori egale. Id-urile primite trebuie să fie exact cele așteptate, în aceeași ordine, calculate independent în JavaScript.
- Agregările sunt comparate cu valori calculate de mână, iar `count` este comparat cu numărul de rânduri obținut prin paginare (F1.5).
- Exportul conține exact rândurile din paginare (F4.1).

**Verificarea testelor prin mutații.** Am stricat pe rând 11 reguli din cod și fiecare a fost prinsă de cel puțin un test. Exemple: fără `id` ca departajare la sortare, `<=` în loc de `<` la cursor, cursorul fără amprenta filtrelor, exportul fără filtre. Criteriul de memorie din benchmark a fost verificat la fel. Prima lui variantă măsura heap-ul fără să forțeze colectarea gunoiului și nu a prins un export care citea totul dintr-o bucată. Varianta corectată măsoară memoria reținută după fiecare lot și prinde acest caz (25 MB în loc de 0,27 MB).

## Revizuirea din M3

**Ce a arătat testul de încărcare.** Cu 5 utilizatori, p95 era 636 ms la listare și 993 ms la agregare, peste obiectiv, deși mediana era 10 ms și 59 ms. Cauza: combinațiile cu un filtru sau o grupare pe o coloană lipsă din indexul ales (`product`, `channel`, `region` grupat după categorie). SQLite găsea rândurile setului în index și citea apoi din tabel fiecare rând, ~100.000 de citiri în ordinea indexului. O astfel de interogare dura ~450 ms, de ~30 de ori mai mult decât fără niciun index. Benchmark-ul M2 nu le prindea, pentru că Q1–Q6 foloseau doar coloanele deja incluse.

**Alternative.** (A) Indexuri acoperitoare complete; (B) scanare forțată din cod (`+datasetId`) când filtrul nu se potrivește cu un index; (C) indexuri dedicate pentru `product` și `channel`; (D) `ANALYZE`. D nu schimbă planul. C nu rezolvă grupările nepotrivite. B dă aceiași timpi ca A, dar adaugă o regulă în constructorul de interogări care trebuie ținută în acord cu indexurile.

**Decizia: A.** Fiecare index conține toate coloanele tabelei, deci oricare index ar alege SQLite, interogarea se calculează doar din index. Numele indexurilor rămân aceleași, iar migrarea are `down`, care revine la varianta M2.

**Experimentul.** Pe 143 de combinații (filtre × sortări × grupări), pe setul de 100.000 de rânduri: listare p95 445 → 14 ms, agregare p95 449 → 15 ms, maxim 462 → 43 ms. În benchmark, Q7–Q10 (exact aceste combinații) trec de la 426–446 ms la 12–15 ms (p50). Q1–Q5 rămân la fel, iar Q6 crește de la 13 la 16 ms. Baza crește de la 19,9 la 28,3 MB.

**Testele.** `server/tests/datasets/indexes.test.js` verifică planul de execuție pentru toate combinațiile de filtre cu toate sortările (cu și fără cursor) și toate grupările. Niciun acces la `records` nu trebuie să fie în afara unui index acoperitor. Același fișier verifică și că, revenind la indexurile M2, filtrul pe produs citește din nou din tabel, deci testul chiar prinde defectul. Benchmark-ul verifică automat Q7–Q10.

**Ce rămâne.** Filtrele fără index dedicat parcurg tot setul din index (~12–15 ms la 100.000 de rânduri), deci timpul crește liniar cu volumul. O coloană nouă în `records` trebuie adăugată și în indexuri. Efectul sub sarcină este în `docs/capacity.md`, „Rezultate”.

## Consecințe și limite

- **Spațiu și scriere:** baza e de ~4 ori mai mare (6,8 → 28,3 MB, cu indexurile M3), iar inserarea e mai lentă. Este acceptabil, pentru că datele se încarcă rar (seed) și se citesc des.
- **Fără salt la pagina N.** Cursorul permite doar „pagina următoare”. Interfața va oferi derulare sau „încarcă mai mult”, nu numere de pagină.
- **Garanția de paginare** e valabilă cât timp datele nu se modifică în timpul parcurgerii. În M2, înregistrările se adaugă doar prin seed.
- **Q5 (grupare pe lună)** câștigă puțin, pentru că gruparea după `substr(date, 1, 7)` cere tot un B-tree temporar. Nici `ANALYZE`, nici forțarea indexului pe dată nu schimbă timpul (~41–47 ms). O coloană calculată pentru lună, cu index, ar fi următorul pas, dar nu e necesară la obiectivul de 1 s.
- **Combinațiile fără index dedicat** (de exemplu doar `product`) parcurg tot setul, dar din index, nu din tabel: ~12–15 ms la 100.000 de rânduri (revizuirea din M3).
- **Concurența** se măsoară prin testul de încărcare (`loadtest/`, rezultatele în `docs/capacity.md`). Toate citirile trec prin aceeași conexiune SQLite, deci o interogare lentă le întârzie pe celelalte; de aceea, sub sarcină, defectul din M3 se vedea mult mai tare decât în benchmark. SQLite are un singur scriitor la un moment dat.
- **Măsurătorile depind de calculator.** Se compară doar rulări de pe aceeași mașină.
