# Rezultatele testului de încărcare

Generat de `node loadtest/run.js` la 2026-12-21T18:54:48.088Z.

## Mediul

- Procesor: AMD Ryzen 5 7535HS with Radeon Graphics, 12 fire de execuție; memorie: 15 GB
- Sistem: Windows_NT 10.0.26300 (x64); Node v26.13.0; SQLite 3.52.0; k6.exe v2.4.0 (commit/dd9395906d, go1.26.11, windows/amd64)
- Baza: fișier SQLite local, aceeași mașină cu k6; serverul pornit cu NODE_ENV=production
- Încălzire 30s (nu se numără), măsurare 3m pe nivel; timp de gândire mediu 4 s

## Mixul pe niveluri

| Nivel | Cereri/s | Erori | Listare p50 / p95 / p99 (ms) | Agregare p50 / p95 / p99 (ms) | Scriere p50 / p95 / p99 (ms) | Obiective |
|---|---|---|---|---|---|---|
| 5 utilizatori | 1.7 | 0.00% | 4 / 21.2 / 27 | 6.7 / 37.8 / 48 | 14.3 / 17.9 / 18.1 | da |
| 20 utilizatori | 7.2 | 0.00% | 4.5 / 22.2 / 108.3 | 5.9 / 41.9 / 67.8 | 16.4 / 23.4 / 32.9 | da |
| 40 utilizatori | 14.2 | 0.00% | 4.5 / 26.1 / 136.1 | 6.5 / 50.4 / 232.8 | 15.1 / 25.9 / 49.5 | da |
| saturație (40, fără pauze) | 133.7 | 0.00% | 294.8 / 428.1 / 482.2 | 297.3 / 427.8 / 487.6 | 312 / 527.7 / 585.8 | da |

Cereri pe tip și erori pe cod:

| Nivel | Listări | Agregări | Scrieri | Erori pe cod |
|---|---|---|---|---|
| 5 utilizatori | 260 | 36 | 17 | niciuna |
| 20 utilizatori | 1049 | 161 | 78 | niciuna |
| 40 utilizatori | 2091 | 314 | 155 | niciuna |
| saturație (40, fără pauze) | 13149 | 1942 | 958 | niciuna |

## Resursele procesului Node (în faza măsurată)

| Nivel | CPU mediu / p95 (% dintr-un nucleu) | RSS început → sfârșit (max), MB | Heap început → sfârșit, MB | Întârzierea buclei p99 / max (ms) |
|---|---|---|---|---|
| 5 utilizatori | 1.4 / 6.2 | 76.2 → 80.1 (80.7) | 23.4 → 25.1 | 21.8 / 25.6 |
| 20 utilizatori | 5.3 / 11 | 83.7 → 85.4 (86.6) | 25.9 → 25.9 | 23.5 / 25.2 |
| 40 utilizatori | 10.4 / 20.1 | 88.7 → 95 (95.8) | 27.8 → 30.7 | 24 / 26.7 |
| saturație (40, fără pauze) | 95.3 / 103.6 | 134.7 → 137.6 (138.8) | 35.1 → 33.8 | 25.3 / 25.9 |

## Scenarii suplimentare

**Serviciul de cursuri căzut (error500), cache gol.** 10 din 10 cereri de curs au primit 502. Durata unei cereri: p50 431.5 ms, max 445.1 ms (limita calculată: 9400 ms). Listările de alături: p95 5.7 ms înainte, 5.2 ms în timpul cererilor de curs; erori 0.00%.

**Serviciul de cursuri căzut (timeout), cache gol.** 10 din 10 cereri de curs au primit 502. Durata unei cereri: p50 9440.9 ms, max 9446.9 ms (limita calculată: 9400 ms). Listările de alături: p95 6.7 ms înainte, 5.8 ms în timpul cererilor de curs; erori 0.00%.

**Același curs cerut de 20 utilizatori deodată, cache gol.** Apeluri către serviciul extern: 20. Cereri eșuate: 0. Durata: p50 42.3 ms, max 44 ms.

**Dublu-click pe tranziții.** 400 cereri `submit` pe 20 analize: 4 reușite, 209 cu 409, 187 altele. Analize corecte după test (SUBMITTED, versiunea 2, un singur rând de istoric): 20 din 20.

**Logul serverului.** Erori interne (500): 61; mesaje SQLITE_BUSY: 244.

## Criteriile de acceptare (docs/capacity.md)

| Criteriu | Îndeplinit | Dovadă |
|---|---|---|
| La 20 de utilizatori: p95 < 500 ms la listare, < 1 s la agregare, erori < 1% | da | listare 22.2 ms, agregare 41.9 ms, erori 0.00% |
| La 40 de utilizatori: degradare treptată, fără erori în lanț (erori < 1%) | da | erori 0.00%, listare p95 26.1 ms |
| Nicio cerere nu primește 500 din cauza blocării bazei de date | nu | mixul: 0 erori 500; tot testul, cu scenariile: 61 erori 500 și 244 mesaje SQLITE_BUSY în logul serverului |
| Memoria procesului nu crește pe durata testului | da | RSS la sfârșit ≤ început + 10% + 10 MB, pe fiecare nivel |
| Serviciu de cursuri căzut (error500): 502 în timp limitat, listări neafectate | da | max 445.1 ms față de 9400 ms (+5%); listare p95 5.7 → 5.2 ms |
| Serviciu de cursuri căzut (timeout): 502 în timp limitat, listări neafectate | da | max 9446.9 ms față de 9400 ms (+5%); listare p95 6.7 → 5.8 ms |
| Dublu-click: exact o reușită pe analiză, restul 409, un singur rând de istoric | nu | 4 reușite, 209 cu 409, 187 altele (500 sau fără răspuns în 60 s); 20/20 analize corecte în baza de date |
