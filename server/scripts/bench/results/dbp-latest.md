# Benchmark DBP — 2026-12-21

Generat de `node --expose-gc scripts/bench/dbp.js`. Nu se editează de mână.

## Mediul

|                   |                                                         |
| ----------------- | ------------------------------------------------------- |
| Procesor          | AMD Ryzen 5 7535HS with Radeon Graphics (12 fire)       |
| Memorie           | 15 GB                                                   |
| Sistem de operare | Windows_NT 10.0.26300 x64                               |
| Node.js           | v26.13.0                                                |
| SQLite            | 3.52.0                                                  |
| Rulări            | 5 de încălzire + 30 măsurate, pentru fiecare interogare |

## Timpi (p50 / p95)

| Interogare                                  |       Fără indexuri |           Indexuri M2 |         Indexuri M3 | M3 față de fără / față de M2 (p50) |
| ------------------------------------------- | ------------------: | --------------------: | ------------------: | ---------------------------------: |
| Q1 Prima pagină, sortată după dată          | 14,96 ms / 15,89 ms |     0,79 ms / 1,11 ms |   0,87 ms / 1,01 ms |                       17,2× / 0,9× |
| Q2 Regiune + perioadă, sortată după dată    | 14,07 ms / 15,27 ms |     0,92 ms / 1,12 ms |   0,88 ms / 1,14 ms |                       16,0× / 1,0× |
| Q3 Pagină după 90.000 de rânduri (cursor)   |  13,72 ms / 14,8 ms |     0,84 ms / 1,12 ms |     0,8 ms / 1,1 ms |                       17,1× / 1,0× |
| Q4 Sortare după cantitate                   |  18,2 ms / 19,23 ms |   14,42 ms / 15,22 ms | 14,43 ms / 14,96 ms |                        1,3× / 1,0× |
| Q5 Valoarea vânzărilor pe lună              | 54,77 ms / 67,34 ms |   40,55 ms / 47,96 ms | 44,01 ms / 49,29 ms |                        1,2× / 0,9× |
| Q6 Valoarea vânzărilor pe regiune           | 46,72 ms / 51,67 ms |   13,23 ms / 13,68 ms |  16,2 ms / 20,27 ms |                        2,9× / 0,8× |
| Q7 Filtru pe produs, sortare după cantitate |  13,27 ms / 13,9 ms | 425,66 ms / 464,36 ms |  12,5 ms / 13,86 ms |                       1,1× / 34,1× |
| Q8 Filtru pe canal, sortare după preț       | 15,29 ms / 15,95 ms | 435,45 ms / 474,37 ms | 15,27 ms / 19,06 ms |                       1,0× / 28,5× |
| Q9 Vânzările unui produs, pe regiune        | 13,59 ms / 14,44 ms | 446,31 ms / 502,65 ms | 12,03 ms / 12,64 ms |                       1,1× / 37,1× |
| Q10 Vânzările unei regiuni, pe categorie    | 15,43 ms / 16,27 ms | 433,48 ms / 473,72 ms | 12,21 ms / 13,01 ms |                       1,3× / 35,5× |

|                          | Fără indexuri | Indexuri M2 | Indexuri M3 |
| ------------------------ | ------------: | ----------: | ----------: |
| Dimensiunea bazei        |        6,8 MB |     19,9 MB |     28,3 MB |
| Seed (100.000 + set mic) |       1530 ms |           — |           — |
| Crearea indexurilor      |             — |      462 ms |      644 ms |

## Exportul CSV (citire în loturi + formatare, cu indexurile M3)

| Set       | Rânduri |     CSV | Durată | Memorie reținută (maxim) |
| --------- | ------: | ------: | -----: | -----------------------: |
| mic       |  20.000 | 1,39 MB | 103 ms |                  0,25 MB |
| principal | 100.000 | 6,84 MB | 509 ms |                  0,26 MB |

## Planurile de execuție (`EXPLAIN QUERY PLAN`)

**Q1 Prima pagină, sortată după dată**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR ORDER BY
indexuri M2:   SEARCH records USING INDEX idx_records_dataset_date (datasetId=?)
indexuri M3:   SEARCH records USING COVERING INDEX idx_records_dataset_date (datasetId=?)
```

**Q2 Regiune + perioadă, sortată după dată**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR ORDER BY
indexuri M2:   SEARCH records USING INDEX idx_records_dataset_region_date (datasetId=? AND region=? AND date>? AND date<?)
indexuri M3:   SEARCH records USING COVERING INDEX idx_records_dataset_region_date (datasetId=? AND region=? AND date>? AND date<?)
```

**Q3 Pagină după 90.000 de rânduri (cursor)**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR ORDER BY
indexuri M2:   SEARCH records USING INDEX idx_records_dataset_date (datasetId=? AND date<?)
indexuri M3:   SEARCH records USING COVERING INDEX idx_records_dataset_date (datasetId=? AND date<?)
```

**Q4 Sortare după cantitate**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR ORDER BY
indexuri M2:   SEARCH records USING INDEX idx_records_dataset_category_date (datasetId=?) | USE TEMP B-TREE FOR ORDER BY
indexuri M3:   SEARCH records USING COVERING INDEX idx_records_dataset_category_date (datasetId=?) | USE TEMP B-TREE FOR ORDER BY
```

**Q5 Valoarea vânzărilor pe lună**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR GROUP BY
indexuri M2:   SEARCH records USING COVERING INDEX idx_records_dataset_category_date (datasetId=?) | USE TEMP B-TREE FOR GROUP BY
indexuri M3:   SEARCH records USING COVERING INDEX idx_records_dataset_category_date (datasetId=?) | USE TEMP B-TREE FOR GROUP BY
```

**Q6 Valoarea vânzărilor pe regiune**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR GROUP BY
indexuri M2:   SEARCH records USING COVERING INDEX idx_records_dataset_region_date (datasetId=?)
indexuri M3:   SEARCH records USING COVERING INDEX idx_records_dataset_region_date (datasetId=?)
```

**Q7 Filtru pe produs, sortare după cantitate**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR ORDER BY
indexuri M2:   SEARCH records USING INDEX idx_records_dataset_category_date (datasetId=?) | USE TEMP B-TREE FOR ORDER BY
indexuri M3:   SEARCH records USING COVERING INDEX idx_records_dataset_category_date (datasetId=?) | USE TEMP B-TREE FOR ORDER BY
```

**Q8 Filtru pe canal, sortare după preț**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR ORDER BY
indexuri M2:   SEARCH records USING INDEX idx_records_dataset_category_date (datasetId=?) | USE TEMP B-TREE FOR ORDER BY
indexuri M3:   SEARCH records USING COVERING INDEX idx_records_dataset_category_date (datasetId=?) | USE TEMP B-TREE FOR ORDER BY
```

**Q9 Vânzările unui produs, pe regiune**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR GROUP BY
indexuri M2:   SEARCH records USING INDEX idx_records_dataset_region_date (datasetId=?)
indexuri M3:   SEARCH records USING COVERING INDEX idx_records_dataset_region_date (datasetId=?)
```

**Q10 Vânzările unei regiuni, pe categorie**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR GROUP BY
indexuri M2:   SEARCH records USING INDEX idx_records_dataset_category_date (datasetId=?)
indexuri M3:   SEARCH records USING COVERING INDEX idx_records_dataset_category_date (datasetId=?)
```

## Criterii de acceptare

- ✅ Q1 folosește un index și nu sortează într-un B-tree temporar
- ✅ Q2 folosește un index și nu sortează într-un B-tree temporar
- ✅ Q3 folosește un index și nu sortează într-un B-tree temporar
- ✅ Q5 folosește un index acoperitor și nu e mai lentă decât fără indexuri (p50)
- ✅ Q6 folosește un index acoperitor și nu e mai lentă decât fără indexuri (p50)
- ✅ Q7 citește doar din index acoperitor și are p95 sub 50 ms
- ✅ Q8 citește doar din index acoperitor și are p95 sub 50 ms
- ✅ Q9 citește doar din index acoperitor și are p95 sub 50 ms
- ✅ Q10 citește doar din index acoperitor și are p95 sub 50 ms
- ✅ Exportul a 100.000 de rânduri nu crește memoria proporțional (0,25 MB la 20.000 de rânduri, 0,26 MB la 100.000)
