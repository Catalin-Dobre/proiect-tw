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

## Limite

- SQLite permite un singur scriitor la un moment dat. Seed-ul blochează alte scrieri cât rulează.
- Datele sintetice au o distribuție uniformă. Pe date reale, unele regiuni sau categorii ar putea domina, iar câștigul ar fi diferit.
- Combinațiile rare de filtre (de exemplu doar `product`) nu au index dedicat și pot citi o parte mare din set.
- Garanția de paginare este valabilă dacă datele nu se modifică în timpul parcurgerii.
