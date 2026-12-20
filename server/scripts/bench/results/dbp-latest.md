# Benchmark DBP — 2026-12-20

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

| Interogare                                |       Fără indexuri |         Cu indexuri | Câștig la p50 |
| ----------------------------------------- | ------------------: | ------------------: | ------------: |
| Q1 Prima pagină, sortată după dată        | 14,99 ms / 17,64 ms |   0,95 ms / 1,11 ms |         15,8× |
| Q2 Regiune + perioadă, sortată după dată  | 15,85 ms / 23,48 ms |   1,14 ms / 1,59 ms |         13,9× |
| Q3 Pagină după 90.000 de rânduri (cursor) | 20,84 ms / 29,72 ms |   0,99 ms / 1,35 ms |         21,1× |
| Q4 Sortare după cantitate                 | 19,44 ms / 22,39 ms |  16,3 ms / 24,09 ms |          1,2× |
| Q5 Valoarea vânzărilor pe lună            | 60,82 ms / 77,73 ms | 46,96 ms / 59,85 ms |          1,3× |
| Q6 Valoarea vânzărilor pe regiune         | 48,41 ms / 52,97 ms |  16,01 ms / 21,2 ms |          3,0× |

|                          | Fără indexuri | Cu indexuri |
| ------------------------ | ------------: | ----------: |
| Dimensiunea bazei        |        6,8 MB |     19,9 MB |
| Seed (100.000 + set mic) |       1524 ms |           — |
| Crearea indexurilor      |             — |      508 ms |

## Exportul CSV (citire în loturi + formatare, cu indexuri)

| Set       | Rânduri |     CSV | Durată | Memorie reținută (maxim) |
| --------- | ------: | ------: | -----: | -----------------------: |
| mic       |  20.000 | 1,39 MB | 137 ms |                  0,19 MB |
| principal | 100.000 | 6,84 MB | 928 ms |                  0,27 MB |

## Planurile de execuție (`EXPLAIN QUERY PLAN`)

**Q1 Prima pagină, sortată după dată**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR ORDER BY
cu indexuri:   SEARCH records USING INDEX idx_records_dataset_date (datasetId=?)
```

**Q2 Regiune + perioadă, sortată după dată**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR ORDER BY
cu indexuri:   SEARCH records USING INDEX idx_records_dataset_region_date (datasetId=? AND region=? AND date>? AND date<?)
```

**Q3 Pagină după 90.000 de rânduri (cursor)**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR ORDER BY
cu indexuri:   SEARCH records USING INDEX idx_records_dataset_date (datasetId=? AND date<?)
```

**Q4 Sortare după cantitate**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR ORDER BY
cu indexuri:   SEARCH records USING INDEX idx_records_dataset_category_date (datasetId=?) | USE TEMP B-TREE FOR ORDER BY
```

**Q5 Valoarea vânzărilor pe lună**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR GROUP BY
cu indexuri:   SEARCH records USING COVERING INDEX idx_records_dataset_category_date (datasetId=?) | USE TEMP B-TREE FOR GROUP BY
```

**Q6 Valoarea vânzărilor pe regiune**

```text
fără indexuri: SCAN records | USE TEMP B-TREE FOR GROUP BY
cu indexuri:   SEARCH records USING COVERING INDEX idx_records_dataset_region_date (datasetId=?)
```

## Criterii de acceptare

- ✅ Q1 folosește un index și nu sortează într-un B-tree temporar
- ✅ Q2 folosește un index și nu sortează într-un B-tree temporar
- ✅ Q3 folosește un index și nu sortează într-un B-tree temporar
- ✅ Q5 folosește un index acoperitor și nu e mai lentă decât fără indexuri (p50)
- ✅ Q6 folosește un index acoperitor și nu e mai lentă decât fără indexuri (p50)
- ✅ Exportul a 100.000 de rânduri nu crește memoria proporțional (0,19 MB la 20.000 de rânduri, 0,27 MB la 100.000)
