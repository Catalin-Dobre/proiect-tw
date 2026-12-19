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
