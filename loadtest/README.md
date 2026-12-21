# Testul de încărcare

Scripturi k6 pentru planul din [`docs/capacity.md`](../docs/capacity.md). Rezultatele comentate sunt
în secțiunea „Rezultate” a acelui document; ultima rulare este în [`results/latest.md`](results/latest.md).

## Ce trebuie instalat

- Node.js 26 și dependențele serverului (`cd server && npm install`).
- k6: `winget install k6` pe Windows sau instalatorul de pe site-ul k6. Dacă `k6` nu este în `PATH`,
  setați `K6_BIN` cu calea completă (pe Windows, `run.js` îl caută și în `C:\Program Files\k6`).

Nu e nevoie de `server/.env`: secretul de sesiune și parola conturilor de test se generează la fiecare rulare.

## Rulare

Din rădăcina repo-ului:

```bash
node loadtest/run.js
```

Durează în jur de 15 minute. Scriptul:

1. creează o bază separată, `loadtest/.data/loadtest.sqlite`, cu migrările și seed-ul (100.000 + 20.000 de rânduri);
2. pornește simulatorul de cursuri și serverul cu `NODE_ENV=production`, pe portul 3300;
3. rulează mixul de operații pe 5, 20 și 40 de utilizatori, cu 30 s de încălzire și 3 minute măsurate pe nivel,
   apoi saturația (40 de utilizatori, fără timp de gândire, 2 minute);
4. rulează scenariile suplimentare și le verifică pe server;
5. scrie `results/latest.md` și `results/latest.json`.

În timpul rulării, k6 afișează avertismente `request timeout` la scenariul cu dublu-click: sunt cererile
rămase fără răspuns, numărate în raport.

Variabile opționale:

| Variabilă | Implicit | Rol |
|---|---|---|
| `LT_LEVELS` | `5,20,40` | Nivelurile de utilizatori simultani; gol = fără niveluri |
| `LT_DURATION` | `3m` | Durata măsurată pe nivel |
| `LT_WARMUP` | `30s` | Încălzirea, care nu se numără |
| `LT_THINK` | `4` | Timpul mediu de gândire, în secunde (variază ±50%) |
| `LT_SAT_VUS` / `LT_SAT_DURATION` | `40` / `2m` | Saturația; `LT_SAT_VUS=0` o sare |
| `LT_PORT` / `LT_SIM_PORT` | `3300` / `4310` | Porturile serverului și ale simulatorului |
| `K6_BIN` | `k6` | Calea către k6 |

O rulare scurtă, pentru verificarea scripturilor:

```bash
LT_LEVELS=5 LT_DURATION=15s LT_WARMUP=5s LT_SAT_DURATION=15s node loadtest/run.js
```

## Fișiere

| Fișier | Rol |
|---|---|
| `run.js` | Pregătește baza, pornește serverul și simulatorul, rulează k6, scrie raportul |
| `mix.js` | Mixul: ~70% listări (1–3 pagini cu cursor), ~20% agregări, ~10% scrieri (analize) |
| `scenarios.js` | Serviciul de cursuri căzut, același curs cerut deodată, dublu-click pe tranziții |
| `lib/common.js` | Login, parametri, numărarea erorilor pe cod |
| `lib/server-with-metrics.js` | Pornește serverul neschimbat și măsoară CPU, memoria și întârzierea buclei de evenimente |

## Cum se citesc rezultatele

- Utilizatorii virtuali sunt analiștii din seed (`ana`, `bob`). Login-ul se face o dată, la început:
  bcrypt este scump și nu face parte din mix.
- În producție, cookie-ul de sesiune este `Secure`. Prin HTTP local, k6 nu l-ar trimite singur, așa că
  scripturile îl pun explicit în cereri. Serverul nu este modificat pentru test.
- k6 și serverul rulează pe același calculator, deci o parte din procesor merge la k6.
  Se compară doar rulări făcute pe același calculator.
- CPU-ul este procentul dintr-un nucleu (100% = un nucleu ocupat tot timpul). Întârzierea buclei de evenimente
  arată cât a stat o cerere la coadă pentru că procesul Node era ocupat.
- Baza de test și rezumatele brute k6 rămân în `.data/`, care nu se urcă.
