# Rezultatele testului de încărcare

Generat de `node loadtest/run.js` la 2026-12-21T17:55:40.342Z.

## Mediul

- Procesor: AMD Ryzen 5 7535HS with Radeon Graphics, 12 fire de execuție; memorie: 15 GB
- Sistem: Windows_NT 10.0.26300 (x64); Node v26.13.0; SQLite 3.52.0; k6.exe v2.4.0 (commit/dd9395906d, go1.26.11, windows/amd64)
- Baza: fișier SQLite local, aceeași mașină cu k6; serverul pornit cu NODE_ENV=production
- Încălzire 30s (nu se numără), măsurare 3m pe nivel; timp de gândire mediu 4 s

## Mixul pe niveluri

| Nivel | Cereri/s | Erori | Listare p50 / p95 / p99 (ms) | Agregare p50 / p95 / p99 (ms) | Scriere p50 / p95 / p99 (ms) | Obiective |
|---|---|---|---|---|---|---|
| 5 utilizatori | 1.9 | 0.00% | 9.7 / 636.1 / 997.2 | 58.5 / 992.7 / 1275.1 | 14.3 / 240.3 / 639.2 | nu |
| 20 utilizatori | 6.5 | 0.00% | 35 / 1005 / 1740.3 | 117.4 / 1353.4 / 2076.2 | 19.3 / 788 / 1528.7 | nu |
| 40 utilizatori | 10 | 0.00% | 835.5 / 3960.4 / 7352.5 | 796.5 / 4941.8 / 7820.9 | 362.3 / 2742.8 / 5179.7 | nu |
| saturație (40, fără pauze) | 11.4 | 0.00% | 3442.1 / 6553.6 / 7307.3 | 3392.6 / 6627.3 / 7372.2 | 3153.5 / 7865.5 / 8862.2 | nu |

Cereri pe tip și erori pe cod:

| Nivel | Listări | Agregări | Scrieri | Erori pe cod |
|---|---|---|---|---|
| 5 utilizatori | 277 | 43 | 15 | niciuna |
| 20 utilizatori | 958 | 151 | 69 | niciuna |
| 40 utilizatori | 1492 | 208 | 105 | niciuna |
| saturație (40, fără pauze) | 1097 | 172 | 95 | niciuna |

## Resursele procesului Node (în faza măsurată)

| Nivel | CPU mediu / p95 (% dintr-un nucleu) | RSS început → sfârșit (max), MB | Heap început → sfârșit, MB | Întârzierea buclei p99 / max (ms) |
|---|---|---|---|---|
| 5 utilizatori | 11.3 / 64.7 | 100.2 → 101.6 (103.2) | 22.9 → 24.5 | 24.5 / 27.6 |
| 20 utilizatori | 44.6 / 98.8 | 104.5 → 103.1 (107.2) | 26.1 → 25.9 | 23.6 / 25.5 |
| 40 utilizatori | 78.7 / 101.8 | 108.3 → 117.7 (117.8) | 28.6 → 29.3 | 24.8 / 27 |
| saturație (40, fără pauze) | 96.9 / 101.3 | 116.8 → 128.4 (128.9) | 30 → 30 | 26.4 / 37.9 |

## Scenarii suplimentare

**Serviciul de cursuri căzut (error500), cache gol.** 10 din 10 cereri de curs au primit 502. Durata unei cereri: p50 456.8 ms, max 496.8 ms (limita calculată: 9400 ms). Listările de alături: p95 8.1 ms înainte, 6.3 ms în timpul cererilor de curs; erori 0.00%.

**Serviciul de cursuri căzut (timeout), cache gol.** 10 din 10 cereri de curs au primit 502. Durata unei cereri: p50 9444.2 ms, max 9448.6 ms (limita calculată: 9400 ms). Listările de alături: p95 8.4 ms înainte, 5.2 ms în timpul cererilor de curs; erori 0.00%.

**Același curs cerut de 20 utilizatori deodată, cache gol.** Apeluri către serviciul extern: 20. Cereri eșuate: 0. Durata: p50 59.5 ms, max 63.1 ms.

**Dublu-click pe tranziții.** 400 cereri `submit` pe 20 analize: 0 reușite, 78 cu 409, 322 altele. Analize corecte după test (SUBMITTED, versiunea 2, un singur rând de istoric): 20 din 20.

**Logul serverului.** Erori interne (500): 81; mesaje SQLITE_BUSY: 324.

## Criteriile de acceptare (docs/capacity.md)

| Criteriu | Îndeplinit | Dovadă |
|---|---|---|
| La 20 de utilizatori: p95 < 500 ms la listare, < 1 s la agregare, erori < 1% | nu | listare 1005 ms, agregare 1353.4 ms, erori 0.00% |
| La 40 de utilizatori: degradare treptată, fără erori în lanț (erori < 1%) | da | erori 0.00%, listare p95 3960.4 ms |
| Nicio cerere nu primește 500 din cauza blocării bazei de date | nu | mixul: 0 erori 500; tot testul, cu scenariile: 81 erori 500 și 324 mesaje SQLITE_BUSY în logul serverului |
| Memoria procesului nu crește pe durata testului | da | RSS la sfârșit ≤ început + 10% + 10 MB, pe fiecare nivel |
| Serviciu de cursuri căzut (error500): 502 în timp limitat, listări neafectate | da | max 496.8 ms față de 9400 ms (+5%); listare p95 8.1 → 6.3 ms |
| Serviciu de cursuri căzut (timeout): 502 în timp limitat, listări neafectate | da | max 9448.6 ms față de 9400 ms (+5%); listare p95 8.4 → 5.2 ms |
| Dublu-click: exact o reușită pe analiză, restul 409, un singur rând de istoric | nu | 0 reușite, 78 cu 409, 322 altele (500 sau fără răspuns în 60 s); 20/20 analize corecte în baza de date |
