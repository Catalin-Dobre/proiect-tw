# WRK: calcule costisitoare în Web Worker

Status: M1, alternative și plan de măsurare. Implementarea este la M3. Măsurătorile din acest document sunt orientative și au fost făcute în Node, nu în browser; măsurătorile oficiale se fac la M3, în aplicația reală.

## Problema

Analistul schimbă filtre, grupări și metrici, iar graficul trebuie să se actualizeze fără ca interfața să înghețe. Pe firul principal al browserului, orice calcul care durează peste câteva zeci de milisecunde se simte ca o blocare: nu merge scrisul, nu se mișcă cursoarele, nu răspunde niciun buton. Un calcul de peste 50 ms este considerat „sarcină lungă” de browsere.

Cerința pachetului: calculele costisitoare se mută într-un Web Worker, iar rezultatul trebuie să fie **identic** cu cel obținut pe firul principal.

## Ce calcul va bloca interfața

Aici trebuie să fim cinstiți. Am măsurat, pe 100.000 de rânduri, cât durează fiecare bucată a unei actualizări de grafic, într-un proces Node 22 pe un procesor Xeon de 2,1 GHz, mediana a 15 rulări după încălzire:

| Operație | Timp |
|---|---:|
| Agregare simplă (suma pe lună) pe obiecte | 7,6 ms |
| Filtre și agregare pe obiecte | 2,1 ms |
| Sortare după cantitate pe obiecte | 17,5 ms |
| Percentile (p50, p95) pe un tablou numeric | 15,7 ms |
| **Parsarea fișierului CSV** (3,8 MB) în obiecte | **46,9 ms** |
| **Copierea a 100.000 de obiecte** între fire (`structuredClone`) | **92,8 ms** |
| Aceleași agregări pe coloane (tablouri tipizate) | 0,3–0,5 ms |
| Copierea a patru tablouri tipizate | 0,1 ms |

Concluzii:

1. **O agregare simplă, singură, nu justifică un worker.** Ia câteva milisecunde.
2. **Ce depășește bugetul unui cadru (16 ms) și pragul de 50 ms** este lanțul complet de după încărcarea setului: parsarea CSV, transformarea în structuri de lucru, sortarea, percentilele și mai multe metrici recalculate la fiecare mișcare a unui filtru. În browser, pe un laptop slab sau pe un telefon, aceleași operații pot dura de 3–6 ori mai mult decât pe un server.
3. **Cel mai mare cost ascuns este copierea obiectelor** între worker și firul principal (93 ms), nu calculul în sine. Această alegere decide dacă worker-ul ajută sau încurcă.

**Varianta de referință, fără worker:** tot lanțul (parsare, filtrare, grupare, sortare, percentile) rulează pe firul principal, la fiecare modificare de filtru. Pe un procesor lent, se depășește pragul de 50 ms și interfața se blochează. Aceasta este varianta față de care comparăm.

**Limită:** în Node nu există fir de interfață și nici un mediu cu procesor încetinit. La M3 repetăm măsurătorile în Chrome, cu „CPU throttling” de 4×, și măsurăm timpul de blocare a firului principal (Long Tasks), nu doar durata calculului.

## Alternative

### 1. Câte fire de lucru

| Variantă | Avantaje | Dezavantaje |
|---|---|---|
| A. Fără worker (referință) | Cel mai simplu | Interfața se blochează pe lanțul complet |
| B. Un singur worker dedicat | Simplu, o singură copie a datelor în memorie, ordinea răspunsurilor este ușor de controlat | Calculele se pun la coadă; un calcul lung întârzie pe următorul |
| C. Pool de workeri | Calcule în paralel pe mai multe nuclee | Datele trebuie trimise fiecărui worker, memorie de mai multe ori, gestiune mai grea; pentru o singură agregare pe un set de 100.000 de rânduri câștigul este mic, iar costul de pornire și de sincronizare este mare |

**Propunere: B**, un singur worker dedicat. Calculul unei interogări este secvențial și scurt când datele sunt bine organizate (vezi mai jos). Un pool aduce complexitate fără câștig vizibil la volumul acesta. Cererile primesc un număr de ordine: dacă utilizatorul schimbă filtrul în timp ce un calcul rulează, rezultatul vechi este ignorat.

### 2. Cum ajung datele la worker

| Variantă | Avantaje | Dezavantaje |
|---|---|---|
| A. Copiere (`postMessage` cu obiecte) | Cel mai ușor de scris | 93 ms pentru 100.000 de obiecte, **chiar pe firul principal**, deci blochează exact ce vrem să protejăm |
| B. Tablouri tipizate copiate | Copierea este de ordinul a 0,1 ms | Datele trebuie convertite în coloane (o dată, la încărcare) |
| C. Tablouri tipizate transferate (`Transferable`) | Fără copiere; proprietatea trece la worker | Firul principal pierde accesul la bufferul transferat, deci trebuie păstrată o singură copie, în worker |
| D. `SharedArrayBuffer` | Ambele fire văd aceeași memorie | Cere antete speciale (`Cross-Origin-Opener-Policy`, `Cross-Origin-Embedder-Policy`), complică serverul și testele; nu aduce nimic pentru un set care se încarcă o singură dată |

**Propunere: B pentru filtre și rezultate, C pentru încărcarea inițială.**

- La încărcare, setul se transformă în coloane: `quantity` și `unitPriceCents` în `Int32Array` (sumele sunt în subunități întregi), iar `region`, `category`, `channel` și luna în `Uint8Array` sau `Uint16Array`, ca indici într-un dicționar. Pentru 100.000 de rânduri coloanele numerice și codurile încap în aproximativ 1 MB, față de peste 100 MB de obiecte JavaScript în heap după încărcare.
- Workerul păstrează coloanele. Firul principal trimite doar **parametrii interogării** (filtre, grupare, metrică), mici, și primește **rezultatul** (câteva zeci de grupuri).
- Transferul și copierea sunt, în mediul meu de măsurare, la același ordin (0,5 ms față de 1,0 ms pentru dus-întors). Diferența contează doar dacă datele s-ar retrimite la fiecare interogare; în designul propus nu se retrimit.

### 3. Unde se face calculul

| Variantă | Avantaje | Dezavantaje |
|---|---|---|
| A. În browser, în worker | Interactivitate imediată, fără rețea la fiecare modificare de filtru; serverul nu e încărcat de 20 de utilizatori care schimbă filtre | Setul trebuie descărcat (export CSV, ≈ 4 MB) și organizat în coloane; calculul se scrie în JavaScript, o dată pentru worker și o dată pentru verificare |
| B. Pe server | Un singur cod de calcul; clientul rămâne simplu | Fiecare mișcare a unui filtru e o cerere de rețea; încarcă serverul (agregările sunt cele mai scumpe interogări); latența depinde de rețea și de numărul de utilizatori |
| C. Hibrid | Serverul rămâne sursa de adevăr pentru agregările standard, workerul face doar recalcularea interactivă | Două implementări care trebuie să dea același rezultat |

**Propunere: A în browser**, cu endpointul de agregare al serverului (`GET /api/datasets/:id/aggregate`, Vali) păstrat ca **referință de corectitudine**: la test, rezultatul workerului pentru un set și o interogare dată se compară cu cel al serverului. Astfel, calculul de pe server nu e doar o alternativă respinsă, ci verifică varianta aleasă.

## Varianta propusă

1. La deschiderea unei analize, clientul descarcă setul printr-o singură cerere (`export.csv`), nu prin 1.000 de pagini de câte 100 de rânduri (cum e notat în `architecture.md`).
2. **Parsarea CSV se face în worker**, nu pe firul principal: este cea mai scumpă etapă de încărcare (47 ms în Node, mai mult în browser). Workerul construiește direct coloanele tipizate.
3. Pentru fiecare modificare de filtru sau de metrică, firul principal trimite parametrii. Workerul calculează și răspunde cu grupurile, ordonate crescător după cheie (ca în contractul de agregare).
4. Un număr de ordine pe cerere face ca răspunsurile întârziate să fie ignorate.
5. Funcțiile de calcul sunt într-un **modul pur** (fără acces la `window` sau la `document`), importat de worker și, la nevoie, de firul principal. Același cod, două locuri de rulare.

## Invarianta: același rezultat în worker și pe firul principal

Rezultatele trebuie să fie egale, nu aproximativ egale. Se obține prin construcție:

- Sumele sunt întregi în subunități. Cea mai mare sumă posibilă, 100.000 de rânduri × cantitate maximă × preț maxim, rămâne mult sub `Number.MAX_SAFE_INTEGER`, deci adunarea este exactă și nu depinde de ordine.
- Media se calculează o singură dată, ca împărțire a două numere întregi exacte, cu aceeași formulă și aceeași rotunjire ca pe server.
- Ordinea grupurilor este definită explicit (după cheie), nu depinde de ordinea de inserare dintr-o structură de date.
- Valorile lipsă și setul gol au un rezultat stabilit în contract (`currency` null pentru `quantity` și `count`, grup unic cu cheia `null` pentru `groupBy=none`).

### Testele

1. **Egalitate** (Vitest, fără browser): aceeași intrare prin funcția pură apelată direct și prin `Worker` din `node:worker_threads` cu același modul, `toEqual` pe rezultate. Intrări: set gol, un rând, valori egale, sume mari, 100.000 de rânduri cu seed fix, toate combinațiile de grupare și metrică.
2. **Concordanță cu serverul**: aceeași interogare pe același set, rezultatul workerului față de `aggregate`.
3. **Ordinea răspunsurilor**: două cereri trimise rapid, la rând; interfața afișează rezultatul celei de-a doua, chiar dacă prima se termină după.
4. **Receptivitate** (E2E, M3): cât timp workerul procesează un set de 100.000 de rânduri, o interacțiune (tastare, mutare de cursor) primește răspuns în sub 100 ms, iar în Chrome Performance nu apar sarcini lungi pe firul principal în afara randării.

## Ce măsurăm la M3

În Chrome, cu aceeași bază de 100.000 de rânduri, cu CPU încetinit de 4×, pentru varianta de referință (fără worker) și pentru cea propusă:

1. Timp total de blocare a firului principal (Total Blocking Time) la încărcarea setului.
2. Cea mai lungă sarcină pe firul principal la o modificare de filtru.
3. Timp de la modificarea filtrului până la graficul actualizat (percepția utilizatorului).
4. Memorie folosită (heap JavaScript) după încărcare.
5. Timpul de pornire al workerului și al primei interogări.

Criteriu de acceptare: cu workerul, nicio sarcină lungă (peste 50 ms) pe firul principal la modificarea unui filtru și un grafic actualizat în sub 200 ms, pe setul de 100.000 de rânduri.

## Limite

- Măsurătorile din acest document sunt din Node, pe un singur calculator, cu date sintetice uniforme. Ele arată raportul dintre costurile operațiilor, nu valorile finale din browser.
- Setul întreg se descarcă în browser. La volume de ordinul milioanelor de rânduri, varianta pe server devine cea potrivită.
- Workerul nu ajută dacă interfața însăși este grea (randarea unui grafic cu zeci de mii de puncte rămâne pe firul principal). Graficele agregate au zeci de puncte, nu mii.
- Un Web Worker nu are acces la `document`. Bibliotecile de grafic rămân pe firul principal.
