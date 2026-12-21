# Ipoteze de sarcină

Status: M1, ipoteze propuse de echipă. Fișa temei 8 dă doar volumul (100.000 de înregistrări), deci utilizatorii simultani și obiectivele de latență sunt propunerile noastre și se confirmă cu profesorul. Testul de încărcare propriu-zis se face la M3.

## Profilul de sarcină

| Parametru | Propunere |
|---|---|
| Volum de date | 100.000 de înregistrări într-un set (minimum impus), plus un set de 20.000. Seed reproductibil |
| Utilizatori simultani | 20 |
| Mix de operații | ~70% listare și filtrare paginată, ~20% agregări, ~10% scrieri (analize, tranziții) |
| Obiective | p95 < 500 ms la listări, p95 < 1 s la agregări, rata erorilor < 1% |

Aceleași obiective sunt în `packages/dbp.md`.

## De ce aceste valori

- **20 de utilizatori simultani** înseamnă 20 de sesiuni active în același interval de timp, nu 20 de cereri în aceeași milisecundă. Este un instrument intern pentru o echipă de analiști, nu un site public. Este suficient de mult ca să scoată la iveală interogări fără index și blocaje la scriere, fără să presupunem mai mult decât poate duce un singur proces Node cu SQLite (de verificat la M3).
- **Mixul** reflectă comportamentul așteptat: majoritatea timpului se petrece răsfoind date, mai rar se cer agregări pentru grafice, iar scrierile (salvarea unei analize, o tranziție) sunt rare.
- **Obiectivele** sunt în dreptul a ce simte un utilizator ca „instantaneu” (sub 0,5 s la răsfoire) și „acceptabil” (sub 1 s la un grafic nou).

## Rata de cereri rezultată

Presupunem că un utilizator activ face o acțiune la 4 secunde în medie (timp de gândire între clickuri) și că răspunsul durează aproximativ 0,3 s.

| Mărime | Calcul | Valoare |
|---|---|---|
| Cereri pe secundă, 20 de utilizatori | 20 / (4 + 0,3) | ≈ 4,7 cereri/s |
| din care listări | 70% | ≈ 3,3 cereri/s |
| din care agregări | 20% | ≈ 0,9 cereri/s |
| din care scrieri | 10% | ≈ 0,5 cereri/s |
| Vârf scurt (de două ori media) | | ≈ 9,5 cereri/s |

Sunt valori mici pentru un server Node. Scopul testului nu este să doboare serverul, ci să arate **cât de repede răspunde** fiecare tip de cerere când mai mulți utilizatori lucrează simultan și când scrierile se întrețes cu citirile.

Timpul de gândire de 4 secunde este o ipoteză. În test se păstrează configurabil, iar rezultatele se citesc împreună cu el.

## Ce poate limita sistemul

| Factor | Efect | Ce măsurăm |
|---|---|---|
| Un singur scriitor în SQLite | Scrierile (≈ 0,5 pe secundă) se pun la coadă; seed-ul blochează alte scrieri cât rulează | Latența scrierilor în timpul listărilor; mesaje `SQLITE_BUSY` |
| Agregări pe tot setul | Cea mai scumpă interogare (Q5, Q6 în `dbp.md`); depinde de indexul acoperitor | p95 la agregare cu și fără indexuri |
| Export | Citește tot setul, în loturi. Un fișier de 100.000 de rânduri are în jur de 4 MB (estimare din date sintetice) | Memoria procesului în timpul exportului; trebuie să rămână aproape constantă |
| Serviciul extern de cursuri | Cu cache, apeluri externe aproape deloc. Cu cache gol și serviciu căzut, o cerere poate dura până la `(1 + RATES_RETRIES) × RATES_TIMEOUT_MS + pauzele` ≈ 9,4 s cu valorile implicite | Numărul de apeluri externe în test (ținta: aproape 0 după încălzire) și durata în scenariul cu simulatorul căzut |
| Limitarea cererilor (`express-rate-limit`, Catalin) | Poate respinge cu 429 cererile testului de încărcare, care vin de la o singură adresă | Limita trebuie ridicată sau dezactivată în profilul de test, altfel se măsoară limitatorul, nu aplicația |
| Procesul Node este unul singur | O interogare lungă sau un calcul sincron blochează celelalte cereri | Latența listărilor în timpul agregărilor |

## Plan de măsurare (M3)

Unealtă: k6 sau Artillery, la alegere, adăugată atunci. Nu se instalează la M1/M2.

Trei niveluri, toate cu aceeași bază populată și cu aceeași versiune a aplicației:

| Nivel | Utilizatori simultani | Scop |
|---|---|---|
| Referință | 5 | Latența de bază, fără concurență |
| Țintă | 20 | Verificarea obiectivelor propuse |
| Stres | 40 | Unde începe să se degradeze și cum: încet, sau cu erori |

Pentru fiecare nivel, durata este de câteva minute, cu o încălzire de 30 de secunde care nu se numără. Se raportează:

- p50, p95 și p99 separat pentru listare, agregare și scriere (nu o medie globală);
- rata erorilor, pe cod de răspuns;
- numărul de cereri pe secundă efectiv atins;
- CPU și memoria procesului Node pe durata testului;
- mediul: procesor, memorie, sistem de operare, versiunile Node și SQLite, fișier sau memorie.

Se compară doar rezultate obținute pe același calculator. Rezultatele oficiale intră în acest document la M3, cu data și comanda exactă folosită.

### Scenarii suplimentare

1. **Serviciul de cursuri căzut**, cu simulatorul în modul `error500` și cache gol: se verifică faptul că o cerere nu ține serverul ocupat mai mult decât `(1 + reîncercări) × timeout`, iar celelalte cereri nu sunt afectate.
2. **Același curs cerut de 20 de utilizatori deodată, cu cache gol**: se numără apelurile către serviciul extern. Fără protecție, fiecare cerere face propriul apel, iar scrierea duplicată în cache este tolerată (`INSERT OR IGNORE`). Dacă numărul de apeluri se dovedește mare, se adaugă o cerere comună pentru aceeași pereche.
3. **Dublu-click pe o tranziție** de 20 de utilizatori pe aceleași analize: exact o cerere reușește pe fiecare analiză, celelalte primesc 409, iar în istoric apare un singur rând per tranziție. Aici se verifică și concurența reală, pe care testele din memorie nu o pot acoperi.

## Criterii de acceptare

- La nivelul „țintă”, p95 sub 500 ms la listare, sub 1 s la agregare, erori sub 1%.
- Nicio cerere nu primește 500 din cauza blocării bazei de date.
- La nivelul „stres”, degradarea este treptată (latență mai mare), nu bruscă (erori în lanț).
- Memoria procesului nu crește pe durata testului.

## Limite ale ipotezelor

- Datele sintetice au distribuție uniformă; pe date reale unele regiuni sau categorii ar domina.
- Utilizatorii virtuali ai testului nu au timpi de gândire reali și parcurg același scenariu. Pe lângă asta, ei rulează pe aceeași mașină cu serverul, deci o parte din procesor merge la generatorul de sarcină.
- Valorile din tabelul de rate sunt calculate, nu măsurate.

## Rezultate (M3)

Rulat pe 21.12.2026, cu `node loadtest/run.js`. Instrucțiunile sunt în [`loadtest/README.md`](../loadtest/README.md), iar raportul complet generat (inclusiv CPU, memorie și criteriile verificate automat) în [`loadtest/results/latest.md`](../loadtest/results/latest.md).

**Mediul.** AMD Ryzen 5 7535HS (6 nuclee, 12 fire), 15 GB RAM, Windows 11, Node 26.13.0, SQLite 3.52.0, k6 2.4.0. Serverul a rulat cu `NODE_ENV=production`, pe o bază SQLite separată, populată de seed (100.000 + 20.000 de rânduri), pe același calculator cu k6. Pe fiecare nivel: 30 s de încălzire, care nu se numără, și 3 minute măsurate. Timpul de gândire a fost de 4 s în medie, cu o variație de ±50%.

### Mixul pe niveluri

Timpii sunt în milisecunde, sub forma p50 / p95 / p99.

| Nivel | Cereri/s | Erori | Listare | Agregare | Scriere |
|---|---|---|---|---|---|
| 5 utilizatori | 1,9 | 0% | 10 / 636 / 997 | 59 / 993 / 1.275 | 14 / 240 / 639 |
| 20 utilizatori | 6,5 | 0% | 35 / 1.005 / 1.740 | 117 / 1.353 / 2.076 | 19 / 788 / 1.529 |
| 40 utilizatori | 10,0 | 0% | 836 / 3.960 / 7.353 | 797 / 4.942 / 7.821 | 362 / 2.743 / 5.180 |
| Saturație: 40, fără pauze | 11,4 | 0% | 3.442 / 6.554 / 7.307 | 3.393 / 6.627 / 7.372 | 3.154 / 7.866 / 8.862 |

| Nivel | CPU mediu / p95, % dintr-un nucleu | Memorie RSS la început → la sfârșit | Întârzierea buclei de evenimente, p99 |
|---|---|---|---|
| 5 utilizatori | 11 / 65 | 100 → 102 MB | 25 ms |
| 20 utilizatori | 45 / 99 | 105 → 103 MB | 24 ms |
| 40 utilizatori | 79 / 102 | 108 → 118 MB | 25 ms |
| Saturație | 97 / 101 | 117 → 128 MB | 26 ms |

### Față de obiective

| Criteriu | Rezultat |
|---|---|
| La 20 de utilizatori: p95 < 500 ms la listare, < 1 s la agregare, erori < 1% | **Nu.** p95 este 1.005 ms la listare și 1.353 ms la agregare. Mediana rămâne mică (35 ms și 117 ms), iar erorile sunt 0%. |
| La 40 de utilizatori: degradare treptată, fără erori în lanț | **Da.** Latența crește, dar nicio cerere nu eșuează. |
| Nicio cerere nu primește 500 din cauza blocării bazei | **Da în mix, nu în scenariul cu dublu-click** (vezi mai jos). |
| Memoria nu crește pe durata testului | **Da.** RSS crește cu cel mult 12 MB într-un nivel, iar heap-ul rămâne între 23 și 30 MB. |

**Capacitatea susținută.** Obiectivul de p95 nu este atins nici măcar la 5 utilizatori. Cele mai multe cereri sunt rapide, dar o parte din combinațiile de filtre sunt lente (vezi blocajul de mai jos). Aplicația ajunge la cel mult ~11 cereri/s, cu 0% erori, iar peste ~20 de utilizatori activi timpii cresc la secunde.

**Blocajul probabil: interogările lente se pun la coadă pe aceeași conexiune SQLite.**

- **Ce arată măsurătorile.** La saturație, procesul folosește un singur nucleu (CPU ~100%). Întârzierea buclei de evenimente rămâne însă ~25 ms, deci firul Node nu este blocat. Cererile așteaptă după baza de date: Sequelize folosește o singură conexiune SQLite pentru citiri, iar interogările se execută una după alta.
- **De ce sunt lente unele interogări.** Pe setul mare, unele combinații durează 460–570 ms fiecare:
  - listarea cu filtru pe `product` sau `channel`, sortată după cantitate sau preț;
  - agregările cu filtru pe `product`, sau pe o regiune grupată după categorie.

  Planificatorul SQLite alege un index doar după `datasetId`. Setul mare conține însă ~83% din rânduri, așa că după index urmează câte o citire din tabel pentru fiecare rând, adică ~100.000 de citiri răzlețe. Pe o copie a bazei, aceeași interogare cu scanarea tabelului forțată durează 14–17 ms, de ~30 de ori mai puțin. `ANALYZE` nu schimbă planul.
- **Legătura cu M2.** Benchmark-ul DBP de la M2 (Q1–Q6) nu conținea aceste combinații, de aceea problema apare abia sub sarcină. Corectarea ține de pachetul DBP: interogările se adaugă în benchmark, se alege între forțarea scanării și un index potrivit, apoi se rulează din nou acest test, ca să avem timpii înainte și după.

**Variația între rulări.** O rulare anterioară, în aceeași seară, a dat valori mai mici, de exemplu p95 627 ms la listare pentru 20 de utilizatori și ~22 cereri/s la saturație. Acea rulare avea însă o eroare în script: numele analizelor se repetau între niveluri, așa că unele scrieri primeau 409 rapid. Concluziile sunt aceleași, dar pe un laptop, cu k6 pe aceeași mașină, timpii pot varia vizibil de la o rulare la alta. Se compară doar rulări făcute pe același calculator, cât mai apropiate în timp.

### Scenariile suplimentare

| Scenariu | Rezultat | Concluzie |
|---|---|---|
| **1. Serviciul de cursuri căzut, cache gol** (simulator în `error500` și apoi în `timeout`) | `error500`: toate cererile primesc 502, în cel mult 0,5 s. `timeout`: toate primesc 502, în 9,45 s. Listările făcute în paralel au p95 ~6 ms, la fel ca înainte. | Limita este respectată: `(1 + 2 reîncercări) × 3 s + 2 × 0,2 s = 9,4 s`, plus ~50 ms costul propriu al cererii. Așteptarea serviciului extern nu ocupă procesul. |
| **2. Același curs cerut de 20 de utilizatori deodată, cache gol** | 20 de cereri, toate 200, și **20 de apeluri** către serviciul extern | Nu există o cerere comună pentru aceeași pereche de monede. Pentru un instrument intern e acceptabil, iar cache-ul rezolvă cererile următoare. Dacă serviciul extern ar avea limite de apeluri, soluția este o singură cerere în curs pentru fiecare pereche și dată (zona `integrations`). |
| **3. Dublu-click pe tranziții**: 20 de utilizatori trimit `submit` pe aceleași 20 de analize (400 de cereri simultane) | Datele rămân corecte: fiecare analiză este `SUBMITTED`, cu versiunea 2 și un singur rând de istoric. Dar doar 78 de cereri primesc 409, iar **322 primesc 500 sau rămân fără răspuns 60 s**. În log apar 324 de mesaje `SQLITE_BUSY`. | Verificarea cu `version` protejează datele, dar serverul nu rezistă la scrieri concurente. Detaliile sunt mai jos. |

**Defectul de la scenariul 3.**

- **Cauza.** În Sequelize cu SQLite, fiecare tranzacție (`sequelize.transaction`, în `transitionAnalysis`) deschide o conexiune nouă la fișierul bazei. Fără `busy_timeout`, tranzacțiile simultane primesc imediat `SQLITE_BUSY`, iar Sequelize le reîncearcă până la `SequelizeTimeoutError` (500). Între timp, altele rămân agățate.
- **Ce am încercat, temporar și fără să intre în cod:**
  - `PRAGMA busy_timeout = 5000` pe fiecare conexiune: reușitele au crescut de la 2 la 19, dar au rămas 41 de erori 500;
  - tranzacții `IMMEDIATE` plus `busy_timeout`: rezultatul a fost mai rău. Conexiunile care așteaptă ocupă firele de lucru ale bibliotecii `sqlite3` (4 în mod implicit), iar tranzacția care ține blocajul nu mai apucă să facă `COMMIT`.

  Prin urmare, setările SQLite nu ajung. Scrierile trebuie trecute prin aplicație una câte una, de exemplu cu o coadă pentru tranzacții sau cu o singură conexiune pentru scriere.
- **Cine se ocupă.** Codul ține de zona `analyses` (Alexandru), iar configurarea conexiunii de `config/database.js` (Catalin). Un dublu-click real înseamnă 2 cereri, nu 400. Totuși, la 40 de utilizatori, scrierile din mix au deja un p95 de 2,7 s, deci limita se vede și în utilizarea normală.

### Limitele rezultatelor

- k6 și serverul împart același procesor, iar măsurătoarea CPU include doar procesul Node.
- Utilizatorii virtuali folosesc două sesiuni (`ana` și `bob`), create o singură dată, în pregătire. Login-ul cu bcrypt nu este măsurat.
- Valorile pentru filtre sunt alese uniform, pe date sintetice uniforme. Pe date reale, filtrele pe valori rare ar fi mai rapide, iar cele pe valori frecvente la fel de lente.
