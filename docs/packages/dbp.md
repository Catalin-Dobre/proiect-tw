# DBP: interogări și volum de date

Status: M2, măsurat pe aplicația reală. Rezultatele sunt în secțiunea [Rezultate M2](#rezultate-m2), iar decizia în [ADR 0001](../adr/0001-dbp-indexuri-acoperitoare-si-paginare-cu-cursor.md).

## Problema

Un set de date are cel puțin 100.000 de înregistrări. Utilizatorul le filtrează, le sortează, le parcurge pe pagini, le agregă și le exportă. Trebuie ca:

- nicio înregistrare să nu lipsească și să nu se repete la paginare;
- serverul să nu încarce tot setul în memorie;
- răspunsurile să respecte obiectivele propuse: p95 sub 500 ms la listare și sub 1 s la agregare, cu 20 de utilizatori simultani.

## Interogările urmărite

| ID | Interogare |
|---|---|
| Q1 | Prima pagină, sortată după dată |
| Q2 | Filtru pe regiune și perioadă, sortat după dată |
| Q3 | O pagină îndepărtată (după 90.000 de rânduri) |
| Q4 | Sortare după cantitate |
| Q5 | Valoarea vânzărilor pe lună, pe tot setul |
| Q6 | Valoarea vânzărilor pe regiune, pe tot setul |

## Alternative

### 1. Indexuri

| Variantă | Avantaje | Dezavantaje |
|---|---|---|
| A. Fără indexuri | Inserare rapidă, fișier mic | Fiecare cerere citește și sortează tot tabelul |
| B. Index simplu pe `datasetId` | Simplu | Nu ajută când setul cerut reprezintă majoritatea tabelului, iar sortarea rămâne |
| C. Indexuri compuse, ex. `(datasetId, region, date)` | Filtrare și sortare direct din index | Agregările pe tot setul pot deveni mai lente |
| D. Indexuri compuse acoperitoare, care includ și `quantity`, `unitPriceCents` | Și agregările se calculează doar din index | Fișier mai mare, inserare mai lentă |

**Propunere: D.** Motivul este în experimentul de mai jos.

### 2. Paginare

| Variantă | Avantaje | Dezavantaje |
|---|---|---|
| Offset (`LIMIT 50 OFFSET 90000`) | Simplă, permite salt la pagina N | Parcurge rândurile sărite; dacă apar sau dispar rânduri între cereri, unele se repetă sau se pierd |
| Cursor (`WHERE (date, id) < (...)`) | Cost aproape constant; pornește de la ultimul rând văzut, nu de la o poziție | Fără salt la pagina N; cursorul trebuie validat |

**Propunere: cursor**, cu `id` ca departajare. Cu un index potrivit, offset nu este lent la acest volum, deci argumentul principal este corectitudinea, nu viteza.

### 3. Date asociate și N+1

Exemplu de N+1: catalogul citește 20 de seturi de date, apoi face câte o interogare pentru autorul fiecăruia, adică 21 în total.

| Variantă | Când se potrivește |
|---|---|
| Eager loading (`include` în Sequelize) | Relații cu un singur obiect, cum este autorul unui set |
| Două interogări (`WHERE id IN (...)`) | Relații cu multe rânduri, unde un JOIN ar multiplica rezultatele |
| Lazy loading în buclă | Nu se folosește pentru liste |

**Propunere:** eager loading pentru autor, doar cu coloanele necesare. Înregistrările nu se încarcă niciodată prin `include` pe un set de date; au endpointul lor paginat.

### 4. Unde se face agregarea

| Variantă | Avantaje | Dezavantaje |
|---|---|---|
| `GROUP BY` în SQL | Se transferă doar grupurile | Depinde de indexuri |
| În JavaScript, pe server | Flexibil | Încarcă toate rândurile și ocupă event loop-ul |
| Tabele cu totaluri precalculate | Foarte rapid | Trebuie ținute la zi și nu acoperă orice combinație de filtre |

**Propunere:** `GROUP BY` în SQL. Totalurile precalculate nu sunt necesare la acest volum.

## Experiment preliminar

Scop: alegerea variantei de pornit, nu raportarea performanței finale.

Condiții: 100.000 de rânduri în setul interogat și 20.000 în altul, date aleatoare cu seed fix, SQLite 3.37.2 apelat din Python într-o mașină virtuală Linux, un singur client, mediana a 25 de rulări.

| Interogare | A. Fără index | B. Simplu | C. Compuse | D. Acoperitoare |
|---|---:|---:|---:|---:|
| Q1 prima pagină | 9,3 ms | 12,5 ms | 0,06 ms | 0,06 ms |
| Q2 regiune + perioadă | 7,3 ms | 10,0 ms | 0,06 ms | 0,06 ms |
| Q3 pagină îndepărtată, offset | 161 ms | 205 ms | 3,5 ms | 3,6 ms |
| Q3 pagină îndepărtată, cursor | 8,4 ms | 11,1 ms | 0,07 ms | 0,12 ms |
| Q4 sortare după cantitate | 12,9 ms | 16,2 ms | **85,6 ms** | 11,1 ms |
| Q5 valoare pe lună | 58,9 ms | 66,5 ms | **139 ms** | 49,5 ms |
| Q6 valoare pe regiune | 36,0 ms | 39,7 ms | **87,6 ms** | 9,8 ms |
| Dimensiunea bazei | 5,3 MB | 6,4 MB | 13,2 MB | 17,3 MB |
| Inserare 20.000 de rânduri | 102 ms | nemăsurat | 202 ms | 256 ms |

Valorile pentru B provin dintr-o rulare separată a aceluiași experiment.

### Ce arată

- **Indexurile compuse simple (C) accelerează listarea, dar încetinesc agregările pe tot setul.** SQLite găsește rândurile în index, apoi caută în tabel cantitatea și prețul fiecăruia, adică 100.000 de căutări într-o ordine diferită de cea din tabel. O citire completă a tabelului este mai rapidă.
- **Indexurile acoperitoare (D) elimină acele căutări** la agregări. În `EXPLAIN QUERY PLAN` apare `USING COVERING INDEX`.
- **Prețul** este o bază de circa trei ori mai mare decât fără indexuri și o inserare de circa 2,5 ori mai lentă. Este acceptabil, pentru că datele se încarcă rar și se citesc des.
- **Sortarea după cantitate sau preț** rămâne la circa 11 ms fără index dedicat. Un index în plus o coboară sub 0,1 ms, dar nu îl adăugăm decât dacă măsurătorile de la M2 arată că este nevoie.

Indexurile propuse sunt definite în [`../architecture.md`](../architecture.md).

## Ce măsurăm la M2

Scriptul din `server/scripts/bench/` rulează aceleași interogări, generate de codul aplicației, pe aceeași bază:

1. Pornește de la baza populată cu seed fix, fără indexurile din migrarea separată.
2. Salvează `EXPLAIN QUERY PLAN`, p50 și p95 pentru Q1–Q6, după câteva rulări de încălzire.
3. Aplică migrarea cu indexuri și repetă pașii.
4. Notează dimensiunea bazei, durata seed-ului și mediul: procesor, memorie, sistem de operare, versiunile Node și SQLite.

Comparăm doar rezultate obținute pe același calculator. Comportamentul cu 20 de utilizatori simultani se verifică la M3, prin testul de încărcare.

### Criterii de acceptare

- Q1, Q2 și Q3 cu cursor folosesc un index și nu conțin `USE TEMP B-TREE FOR ORDER BY`.
- Q5 și Q6 folosesc un index acoperitor și nu sunt mai lente decât fără indexuri.
- Parcurgerea tuturor paginilor întoarce exact înregistrările așteptate, o singură dată, pentru fiecare sortare, inclusiv cu multe valori egale.
- Agregările sunt corecte pe un set mic, calculat manual.
- Exportul a 100.000 de rânduri nu crește memoria proporțional cu numărul de rânduri.

## Rezultate M2

Rulare: `cd server && node --expose-gc scripts/bench/dbp.js`. Scriptul recreează baza de la zero, deci rezultatele se pot reproduce. Raportul complet, cu planurile de execuție, este în [`server/scripts/bench/results/dbp-latest.md`](../../server/scripts/bench/results/dbp-latest.md).

Mediu: AMD Ryzen 5 7535HS (12 fire), 15 GB RAM, Windows 11, Node.js 26.13.0, SQLite 3.52.0. Timpii includ tot drumul din serviciul aplicației (verificarea setului de date, Sequelize, construirea răspunsului), nu doar SQL-ul. Fiecare interogare: 5 rulări de încălzire, apoi 30 măsurate.

| Interogare | Fără indexuri (p50 / p95) | Cu indexuri (p50 / p95) | Plan cu indexuri |
|---|---:|---:|---|
| Q1 prima pagină | 15,0 / 17,6 ms | 1,0 / 1,1 ms | `SEARCH ... USING INDEX idx_records_dataset_date` |
| Q2 regiune + perioadă | 15,9 / 23,5 ms | 1,1 / 1,6 ms | `SEARCH ... USING INDEX idx_records_dataset_region_date` |
| Q3 după 90.000 de rânduri, cursor | 20,8 / 29,7 ms | 1,0 / 1,4 ms | `SEARCH ... USING INDEX idx_records_dataset_date (datasetId=? AND date<?)` |
| Q4 sortare după cantitate | 19,4 / 22,4 ms | 16,3 / 24,1 ms | index pentru `datasetId` + `USE TEMP B-TREE FOR ORDER BY` |
| Q5 valoare pe lună | 60,8 / 77,7 ms | 47,0 / 59,9 ms | `USING COVERING INDEX` + `USE TEMP B-TREE FOR GROUP BY` |
| Q6 valoare pe regiune | 48,4 / 53,0 ms | 16,0 / 21,2 ms | `USING COVERING INDEX idx_records_dataset_region_date` |

| | Fără indexuri | Cu indexuri |
|---|---:|---:|
| Dimensiunea bazei | 6,8 MB | 19,9 MB |
| Seed (120.000 de rânduri) | ~1,5 s | — |
| Crearea indexurilor | — | ~0,5 s |

Exportul (citire în loturi de 1.000 + formatare CSV) reține cel mult **0,19 MB** la 20.000 de rânduri și **0,27 MB** la 100.000, deci memoria nu crește cu numărul de rânduri. Exportul complet al setului principal (6,8 MB de CSV) durează sub 1 s.

### Criteriile de acceptare

| Criteriu | Rezultat | Dovadă |
|---|---|---|
| Q1, Q2, Q3 folosesc un index, fără `USE TEMP B-TREE FOR ORDER BY` | ✅ | planurile de mai sus, verificate automat de script |
| Q5, Q6 folosesc un index acoperitor și nu sunt mai lente | ✅ | idem |
| Paginarea întoarce fiecare rând exact o dată, la orice sortare, cu multe valori egale | ✅ | `server/tests/datasets/records.api.test.js`: 24 de combinații sortare × filtre, comparate cu ordinea calculată independent |
| Agregările sunt corecte pe un set mic, calculat manual | ✅ | `server/tests/datasets/aggregate.api.test.js` |
| Exportul nu crește memoria proporțional | ✅ | scriptul, verificat automat |

Scriptul iese cu cod 1 dacă un criteriu automat nu este îndeplinit. Verificarea a fost încercată și invers: cu un export modificat temporar să citească totul dintr-o bucată, memoria reținută a urcat la 25 MB la 100.000 de rânduri, iar criteriul a picat.

### Ce arată

- **Listarea (Q1–Q3) devine de 14–21 de ori mai rapidă** și nu mai sortează rândurile, pentru că indexul le dă deja în ordinea cerută. Pagina de după 90.000 de rânduri costă cât prima: cursorul pornește direct de la ultimul rând văzut. Cu indexuri, ~1 ms este mai ales costul aplicației (două interogări, Sequelize), nu al SQL-ului.
- **Q4 rămâne aproape la fel (~16 ms)**, pentru că niciun index nu începe cu `quantity`. Este cu mult sub obiectivul de 500 ms, deci, cum am propus la M1, nu adăugăm un index dedicat. Fiecare index în plus mărește fișierul și încetinește inserarea.
- **Q6 devine de 3 ori mai rapidă**: indexul acoperitor pe regiune dă rândurile deja grupate, deci nu mai e nevoie de o sortare temporară.
- **Q5 câștigă puțin (~1,3×).** Gruparea se face după o expresie, `substr(date, 1, 7)`, deci SQLite tot construiește un B-tree temporar pentru grupuri. Timpul vine din agregarea celor 100.000 de rânduri, nu din citirea lor. Am verificat două variante: `ANALYZE` nu schimbă planul, iar indexul pe dată, forțat cu `INDEXED BY`, dă același timp (~41 ms). La 47 ms, Q5 rămâne mult sub obiectivul de 1 s, deci nu justifică o coloană calculată pentru lună sau totaluri precalculate.
- **Prețul:** baza ocupă de circa 3 ori mai mult (6,8 → 19,9 MB), iar crearea indexurilor durează ~0,5 s, la fel ca în experimentul de la M1.

## Rezultate M3: defectul găsit de testul de încărcare

### Problema

Testul de încărcare (`docs/capacity.md`, „Rezultate”) nu a atins obiectivul de p95 nici la 5 utilizatori: listare 636 ms, agregare 993 ms. Mediana era însă mică (10 ms și 59 ms), deci doar o parte din cereri erau lente. Am măsurat toate combinațiile de filtre (câte unul sau două, plus toate deodată) cu fiecare sortare și fiecare grupare: 143 de interogări pe setul mare. Dintre ele, 30 durau peste 100 ms, toate în jur de 450 ms.

**Cauza.** Indexurile din M2 conțineau doar o parte din coloane. Când un filtru sau o grupare folosea o coloană lipsă din indexul ales (`product`, `channel`, sau `region` când se grupează după categorie), SQLite găsea rândurile setului în index, apoi citea din tabel fiecare dintre cele ~100.000 de rânduri, ca să verifice coloana lipsă. Setul mare conține ~83% din tabel, deci indexul pe `datasetId` nu restrânge aproape nimic, iar citirile din tabel, în ordinea indexului, nu în ordinea fișierului, costă de ~30 de ori mai mult decât o scanare completă. `ANALYZE` nu schimbă alegerea.

Este aceeași problemă pe care experimentul de la M1 o arătase pentru agregări (indexurile compuse simple, fără coloanele de calcul). În M2 au fost acoperite doar coloanele folosite de Q1–Q6, iar combinațiile cu `product` sau `channel` nu erau în benchmark.

### Alternative

| Variantă | Rezultat pe cele 143 de interogări | Cost |
|---|---|---|
| **A. Indexuri acoperitoare complete:** cele trei indexuri recreate cu toate coloanele tabelei | listare p95 14 ms, agregare p95 15 ms (max 43 ms); niciuna peste 100 ms | baza crește cu ~8 MB (20 → 28 MB); crearea indexurilor durează 0,6 s în loc de 0,5 s |
| **B. Scanare forțată:** în cod, pentru filtrele care nu se potrivesc cu un index, `+datasetId`, ca SQLite să nu folosească indexul | 14–17 ms pe cazurile lente | o regulă nouă în constructorul de interogări, care trebuie ținută în acord cu indexurile, și se poate strica la un index nou |
| C. Indexuri dedicate pentru `product` și `channel` | mai rapid pe acele filtre | încă două indexuri; nu rezolvă grupările care nu se potrivesc cu indexul ales |
| D. `ANALYZE` (statistici pentru planificator) | planul nu se schimbă | — |

**Decizia: varianta A** (migrarea `server/migrations/20261221120000-widen-records-indexes.js`). Oricare index ar alege SQLite, este acoperitor, deci regula se respectă fără cod special. Detaliile sunt în ADR 0001, revizuit.

### Măsurători

Benchmark-ul are acum trei faze (fără indexuri, indexurile M2, indexurile M3) și patru interogări noi, Q7–Q10, exact combinațiile lente. Timpii sunt p50 / p95, prin serviciul aplicației, cu 5 rulări de încălzire și 30 măsurate:

| Interogare | Fără indexuri | Indexuri M2 | Indexuri M3 |
|---|---:|---:|---:|
| Q1 prima pagină | 15,0 / 15,9 ms | 0,8 / 1,1 ms | 0,9 / 1,0 ms |
| Q2 regiune + perioadă | 14,1 / 15,3 ms | 0,9 / 1,1 ms | 0,9 / 1,1 ms |
| Q3 după 90.000 de rânduri, cursor | 13,7 / 14,8 ms | 0,8 / 1,1 ms | 0,8 / 1,1 ms |
| Q4 sortare după cantitate | 18,2 / 19,2 ms | 14,4 / 15,2 ms | 14,4 / 15,0 ms |
| Q5 valoare pe lună | 54,8 / 67,3 ms | 40,6 / 48,0 ms | 44,0 / 49,3 ms |
| Q6 valoare pe regiune | 46,7 / 51,7 ms | 13,2 / 13,7 ms | 16,2 / 20,3 ms |
| **Q7** filtru pe produs, sortare după cantitate | 13,3 / 13,9 ms | **425,7 / 464,4 ms** | 12,5 / 13,9 ms |
| **Q8** filtru pe canal, sortare după preț | 15,3 / 16,0 ms | **435,5 / 474,4 ms** | 15,3 / 19,1 ms |
| **Q9** vânzările unui produs, pe regiune | 13,6 / 14,4 ms | **446,3 / 502,7 ms** | 12,0 / 12,6 ms |
| **Q10** vânzările unei regiuni, pe categorie | 15,4 / 16,3 ms | **433,5 / 473,7 ms** | 12,2 / 13,0 ms |

| | Fără indexuri | Indexuri M2 | Indexuri M3 |
|---|---:|---:|---:|
| Dimensiunea bazei | 6,8 MB | 19,9 MB | 28,3 MB |
| Crearea indexurilor | — | 0,46 s | 0,64 s |

**Ce arată.**

- **Indexurile din M2 făceau Q7–Q10 de ~30 de ori mai lente decât fără niciun index.** Un index ales greșit poate costa mai mult decât lipsa lui: SQLite a ales indexul pentru că restrânge căutarea la un set, dar fiecare rând găsit cerea apoi o citire din tabel.
- **Cu indexurile M3, Q7–Q10 revin la ~12–15 ms**, cât o scanare completă. Ele parcurg în continuare tot setul, dar din index, fără citiri din tabel. Un index dedicat le-ar aduce sub 1 ms, dar 15 ms sunt mult sub obiectiv, deci nu adăugăm încă un index (consecvent cu Q4).
- **Q1–Q5 rămân la fel.** Q6 este puțin mai lentă (13 → 16 ms), pentru că indexul pe regiune are acum mai multe coloane de citit.
- **Prețul:** încă 8 MB, cam o copie în plus a tabelei, și 0,2 s la crearea indexurilor.

### Criteriile de acceptare (M3)

| Criteriu | Rezultat | Dovadă |
|---|---|---|
| Criteriile M2 (Q1–Q3 fără sortare temporară, Q5–Q6 acoperitoare, exportul fără creștere de memorie) | da | benchmark-ul, verificat automat |
| Q7–Q10 citesc doar din index acoperitor și au p95 sub 50 ms | da | benchmark-ul, verificat automat |
| Nicio listare (filtre × sortări, cu și fără cursor) și nicio agregare (filtre × grupări) nu citește din tabel | da | `server/tests/datasets/indexes.test.js`: planul de execuție verificat pentru toate combinațiile |
| Defectul este prins de test | da | același fișier: cu indexurile M2, filtrul pe produs citește din tabel, iar testul o constată |

## Limite

- SQLite permite un singur scriitor la un moment dat. Seed-ul blochează alte scrieri cât rulează.
- Datele sintetice au o distribuție uniformă. Pe date reale, unele regiuni sau categorii ar putea domina, iar câștigul ar fi diferit.
- Filtrele fără index dedicat (`product`, `channel`, sau sortarea după cantitate ori preț) parcurg tot setul din index: ~12–15 ms la 100.000 de rânduri. Timpul crește liniar cu numărul de rânduri; la ~3 milioane de rânduri ar ajunge la obiectivul de 500 ms.
- Indexurile acoperitoare complete țin, practic, încă o copie a tabelei în fiecare index. O coloană nouă în `records` trebuie adăugată și în indexuri, altfel defectul revine; testul din `indexes.test.js` ar pica.
- Garanția de paginare este valabilă dacă datele nu se modifică în timpul parcurgerii.
