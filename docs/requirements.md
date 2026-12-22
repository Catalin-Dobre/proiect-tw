# Cerințe

Aplicație web pentru analiza interactivă a unor seturi mari de date (tema 8, pachetele
obligatorii WRK și DBP). Utilizatorii explorează seturi de date de vânzări, calculează
indicatori, construiesc vizualizări, își salvează analizele și exportă rezultatele.

Schema bazei de date și contractul API sunt în [`architecture.md`](architecture.md). Acest
document descrie cine ce poate face, fluxurile cu criteriile lor de acceptare, regulile de
business și invariantele. Toate regulile de mai jos se verifică pe server; interfața doar le
reflectă.

## 1. Actori și roluri

| Actor                       | Cine este                                            | Cum obține rolul                                         |
| --------------------------- | ---------------------------------------------------- | -------------------------------------------------------- |
| Vizitator                   | Utilizator neautentificat                            | —                                                        |
| `analyst` (rolul obișnuit)  | Utilizator care explorează date și creează analize   | La înregistrare (singurul rol posibil prin înregistrare) |
| `admin` (rolul privilegiat) | Gestionează catalogul, analizele trimise și rolurile | Din seed sau de la alt admin                             |

### Permisiuni

| Operație                                                    | Vizitator |            `analyst`             | `admin` |
| ----------------------------------------------------------- | :-------: | :------------------------------: | :-----: |
| Înregistrare, autentificare                                 |    da     |                —                 |    —    |
| Deconectare, vizualizarea propriului cont                   |    nu     |                da                |   da    |
| Vizualizarea catalogului de seturi de date                  |    nu     |                da                |   da    |
| Filtrare, sortare, paginare, agregări, export CSV           |    nu     |                da                |   da    |
| Crearea, editarea, ștergerea seturilor de date              |    nu     |                nu                |   da    |
| Crearea unei analize                                        |    nu     |                da                |   da    |
| Vizualizarea unei analize                                   |    nu     | proprii + `PUBLISHED` ale altora |  toate  |
| Editarea, ștergerea, istoricul unei analize                 |    nu     |             proprii              |  toate  |
| Trimiterea spre publicare (`submit`), revizuirea (`revise`) |    nu     |             proprii              | proprii |
| Publicarea (`publish`), respingerea (`reject`)              |    nu     |                nu                |   da    |
| Arhivarea (`archive`)                                       |    nu     |             proprii              |  toate  |
| Lista utilizatorilor, schimbarea rolului                    |    nu     |                nu                |   da    |

Fără autentificare, orice rută din API în afară de înregistrare, autentificare, deconectare și
`GET /api/health` răspunde 401; în interfață, vizitatorul este trimis la pagina de login, apoi
înapoi la pagina cerută. Un utilizator autentificat fără drept primește 403. O analiză pe care
utilizatorul nu are voie s-o vadă răspunde 404, ca pentru una inexistentă: cine nu o poate
vedea nu află nici că există.

## 2. Cazuri de utilizare

| Cod | Caz de utilizare                                      | Actori          | Flux |
| --- | ----------------------------------------------------- | --------------- | ---- |
| UC1 | Înregistrare, autentificare, deconectare              | vizitator, toți | F5   |
| UC2 | Explorarea unui set de date (filtre, sortare, pagini) | analyst, admin  | F1   |
| UC3 | Agregări pe lună, regiune, categorie sau canal        | analyst, admin  | F1   |
| UC4 | Salvarea, editarea și ștergerea unei analize          | analyst, admin  | F2   |
| UC5 | Trimiterea, publicarea, respingerea, arhivarea        | analyst, admin  | F2   |
| UC6 | Gestionarea catalogului de seturi de date             | admin           | F3   |
| UC7 | Gestionarea rolurilor utilizatorilor                  | admin           | F3   |
| UC8 | Exportul CSV, opțional în altă monedă                 | analyst, admin  | F4   |

## 3. Fluxuri și criterii de acceptare

Toate răspunsurile de eroare folosesc formatul comun din `architecture.md`
(`{ "error": { "code", "message", "details"? } }`).

### F1. Analistul explorează un set de date

1. Analistul deschide catalogul și alege un set de date.
2. Aplică filtre (perioadă, regiune, categorie, produs, canal) și o sortare.
3. Parcurge rezultatele pagină cu pagină.
4. Cere agregări (de exemplu venitul pe lună) pentru aceleași filtre.

**Criterii de acceptare**

- **F1.1** Parcurgând toate paginile cu aceleași filtre și aceeași sortare, fiecare
  înregistrare care corespunde filtrelor apare exact o dată (niciuna lipsă, niciuna
  repetată), dacă datele nu se modifică în timpul parcurgerii.
- **F1.2** O pagină are cel mult 100 de rânduri; `limit` în afara intervalului 1–100 → 400.
- **F1.3** Un filtru sau o sortare invalidă (dată greșită, `dateFrom` > `dateTo`, canal
  necunoscut, parametru necunoscut) → 400 `VALIDATION_ERROR`, cu câmpul în `details`.
- **F1.4** Un cursor folosit cu alte filtre sau altă sortare decât cele cu care a fost creat → 400.
- **F1.5** Suma valorilor din `aggregate` cu `metric=count` este egală cu numărul de
  înregistrări obținute parcurgând toate paginile cu aceleași filtre.
- **F1.6** Un set de date inexistent → 404. Fără autentificare → 401.

### F2. Analistul salvează o analiză și o trimite spre publicare; adminul o publică sau o respinge

1. Analistul salvează o analiză (nume, set de date, configurație: filtre, grupare, metrică,
   tip de grafic). Analiza pornește în starea `DRAFT`.
2. O editează cât timp e `DRAFT`, apoi o trimite spre publicare (`submit`).
3. Adminul o publică (`publish`) sau o respinge cu un comentariu (`reject`).
4. O analiză respinsă poate fi readusă în `DRAFT` (`revise`) și retrimisă. Una publicată poate
   fi arhivată (`archive`).

**Criterii de acceptare**

- **F2.1** Sunt acceptate doar tranzițiile din tabelul de la 4.1. Orice altă tranziție → 409.
- **F2.2** Un analist care încearcă `publish` sau `reject` → 403, iar starea nu se schimbă.
- **F2.3** O analiză care nu e în `DRAFT` nu mai poate fi editată → 409.
- **F2.4** O analiză se poate șterge doar în `DRAFT` sau `REJECTED`; altfel → 409.
- **F2.5** `reject` fără comentariu (sau doar cu spații) → 400.
- **F2.6** O cerere cu `version` veche (de exemplu un dublu-click pe „Publică”) → 409, iar
  tranziția se înregistrează o singură dată.
- **F2.7** Fiecare tranziție reușită apare în istoric cu starea veche, starea nouă, autorul,
  comentariul și momentul ei.
- **F2.8** Un analist nu vede analizele `DRAFT`, `SUBMITTED`, `REJECTED` sau `ARCHIVED` ale
  altora (404), dar le vede pe cele `PUBLISHED`, fără să le poată modifica (403).
- **F2.9** Două analize ale aceluiași proprietar nu pot avea același nume → 409.
- **F2.10** Configurația trebuie să fie validă: set de date existent, grupare și metrică
  dintre cele permise la agregări. Altfel → 400.

### F3. Adminul gestionează catalogul și utilizatorii

1. Adminul creează un set de date (nume, descriere, sursă, monedă), îl editează sau îl șterge.
2. Adminul vede lista utilizatorilor și schimbă rolul unuia dintre ei.

**Criterii de acceptare**

- **F3.1** Orice operație de scriere pe seturi de date sau pe roluri, făcută de un analist → 403.
- **F3.2** Un set de date creat prin API este gol (`rowCount = 0`). Înregistrările se adaugă doar
  prin seed.
- **F3.3** Numele unui set de date este unic → 409 la duplicat.
- **F3.4** Un set de date cu analize atașate nu se poate șterge → 409. Unul fără analize se
  șterge împreună cu înregistrările lui.
- **F3.5** Moneda unui set de date care are înregistrări nu se mai poate schimba → 409.
- **F3.6** Lista utilizatorilor nu conține niciodată parola sau hash-ul ei.
- **F3.7** Un admin nu își poate schimba propriul rol → 409. Astfel există mereu cel puțin un
  admin.
- **F3.8** Schimbarea de rol are efect la următoarea cerere a utilizatorului, fără să fie nevoie
  de o nouă autentificare: un admin retrogradat primește 403 imediat pe rutele de admin.
- **F3.9** Rolul nou trebuie să fie `analyst` sau `admin`; altfel → 400. Utilizator inexistent → 404.

### F4. Exportul rezultatelor, opțional în altă monedă

1. Analistul aplică filtre pe un set de date și cere exportul CSV.
2. Opțional, alege altă monedă decât cea a setului.

**Criterii de acceptare**

- **F4.1** CSV-ul conține exact rândurile pe care le-ar obține parcurgând toate paginile cu
  aceleași filtre și aceeași sortare.
- **F4.2** Cu altă monedă, fișierul păstrează sumele originale și adaugă suma convertită,
  cursul și data cursului; tot fișierul folosește un singur curs.
- **F4.3** Dacă serviciul de cursuri nu răspunde, se folosește cursul din cache, iar data lui
  apare în fișier. Fără curs în cache → 502 `EXTERNAL_SERVICE_ERROR`, înainte de a trimite
  vreun rând. Utilizatorul nu primește niciodată o sumă calculată cu un curs greșit.
- **F4.4** O valoare text care începe cu `=`, `+`, `-` sau `@` este prefixată cu apostrof, ca să
  nu fie executată ca formulă în programele de calcul tabelar.
- **F4.5** Exportul nu încarcă tot setul de date în memorie.

### F5. Înregistrare, autentificare și deconectare

1. Vizitatorul își creează un cont cu email și parolă.
2. Se autentifică și primește o sesiune.
3. Folosește aplicația, apoi se deconectează.

**Criterii de acceptare**

- **F5.1** Înregistrarea creează întotdeauna un cont `analyst`. Cererea nu poate alege rolul: un
  câmp `role` (ca orice câmp necunoscut) → 400, fără să se creeze contul. Răspuns 201 cu `id`,
  `email`, `role`, `createdAt`, fără parolă sau hash.
- **F5.2** Emailul trebuie să aibă format valid și este unic fără a ține cont de majuscule →
  409 la duplicat.
- **F5.3** Parola are cel puțin 8 caractere și cel mult 72 de octeți în UTF-8 (limita bcrypt;
  o literă cu diacritice ocupă 2 octeți); altfel → 400. Parola se salvează doar ca hash bcrypt,
  niciodată în clar.
- **F5.4** La autentificare, un email inexistent și o parolă greșită primesc același răspuns
  (401, același mesaj), ca să nu se poată afla ce conturi există.
- **F5.5** După 10 încercări eșuate de autentificare în 15 minute, de la aceeași adresă → 429
  `RATE_LIMITED`.
- **F5.6** Sesiunea este un token JWT într-un cookie `httpOnly` (inaccesibil din JavaScript),
  `SameSite=Strict`, `Secure` în producție, cu expirare.
- **F5.7** `GET /api/auth/me` întoarce utilizatorul curent; fără sesiune validă → 401.
- **F5.8** După deconectare, cookie-ul este șters, iar cererile următoare din acel browser
  primesc 401.
- **F5.9** Parolele, hash-urile și tokenurile nu apar în niciun răspuns și în niciun log.

## 4. Reguli de business

### 4.1 Ciclul de viață al unei analize

```mermaid
stateDiagram-v2
    [*] --> DRAFT : creare
    DRAFT --> SUBMITTED : submit (proprietar)
    SUBMITTED --> PUBLISHED : publish (admin)
    SUBMITTED --> REJECTED : reject (admin, comentariu obligatoriu)
    REJECTED --> DRAFT : revise (proprietar)
    PUBLISHED --> ARCHIVED : archive (proprietar sau admin)
    ARCHIVED --> [*]
```

| Acțiune   | Tranziție                 | Cine                   | Condiții                  |
| --------- | ------------------------- | ---------------------- | ------------------------- |
| `submit`  | `DRAFT` → `SUBMITTED`     | proprietarul           | configurație validă       |
| `publish` | `SUBMITTED` → `PUBLISHED` | admin                  | —                         |
| `reject`  | `SUBMITTED` → `REJECTED`  | admin                  | comentariu obligatoriu    |
| `revise`  | `REJECTED` → `DRAFT`      | proprietarul           | —                         |
| `archive` | `PUBLISHED` → `ARCHIVED`  | proprietarul sau admin | arhivarea este definitivă |

- Editarea configurației și a numelui: doar în `DRAFT`, de proprietar sau admin.
- Ștergerea: doar în `DRAFT` sau `REJECTED`, de proprietar sau admin. Analizele trimise,
  publicate sau arhivate rămân, ca istoricul lor să nu se piardă.
- Fiecare modificare reușită (editare sau tranziție) crește `version` cu 1. Cererea trebuie să
  trimită versiunea curentă; altfel → 409.
- Ordinea verificărilor la editare: analiza există și e vizibilă (404) → dreptul (403) → starea
  (409) → datele (400) → versiunea (409).
- Ordinea verificărilor la o tranziție: analiza există și e vizibilă (404) → forma cererii și
  acțiunea (400) → dreptul (403) → comentariul (400) → starea (409) → versiunea (409).

### 4.2 Seturi de date

- Doar adminul creează, editează și șterge seturi de date.
- `rowCount` și `createdBy` sunt stabilite de server, nu se acceptă în cerere.
- Toate înregistrările unui set au moneda setului; sumele sunt întregi, în subunități.

### 4.3 Utilizatori

- Înregistrarea creează doar `analyst`. Primul admin vine din seed.
- Doar un admin schimbă roluri și nu își poate schimba propriul rol.
- Nu există ștergere de utilizatori prin API. În baza de date, un utilizator cu seturi de date,
  analize sau tranziții nu poate fi șters (`RESTRICT`).

## 5. Invariante

Reguli care nu au voie să fie încălcate, indiferent de interfață sau de ordinea cererilor.

| Cod | Invariantă                                                                                                                | Unde e protejată                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| I1  | O analiză care nu e în `DRAFT` (deci și una `PUBLISHED` sau `ARCHIVED`) nu mai poate fi modificată.                       | Serviciul de analize; actualizarea se face condiționat de stare și versiune în aceeași interogare. |
| I2  | Paginarea și filtrarea pe server nu pierd și nu repetă înregistrări (F1.1).                                               | Ordonare stabilă (coloană + `id`) și paginare pe cursor.                                           |
| I3  | Integritatea datelor: cantitate > 0, preț ≥ 0, date valide, roluri și stări din listele permise, chei străine, unicități. | Constrângeri `CHECK`, `UNIQUE`, `FOREIGN KEY` în SQLite.                                           |
| I4  | Există mereu cel puțin un admin.                                                                                          | Serviciul de utilizatori (un admin nu își schimbă propriul rol).                                   |
| I5  | O tranziție se înregistrează o singură dată, chiar la cereri repetate sau concurente.                                     | Câmpul `version` și actualizarea condiționată, în tranzacție.                                      |
| I6  | Calculele produc același rezultat în Web Worker și pe firul principal (pachetul WRK, M3).                                 | Teste care compară cele două variante pe aceleași date.                                            |

Invariantele I1 și I5 sunt cele protejate la nivel de backend și bază de date, cerute de
specificație. Fiecare invariantă are teste automate (vezi `testing.md`).

## 6. Cerințe nefuncționale

- **Stack:** JavaScript cu module ES (fără TypeScript), Node.js 26 LTS, Express, Sequelize +
  SQLite, React + Vite.
- **Securitate:** parole hash-uite cu bcrypt, secrete doar în `.env`, validarea tuturor
  intrărilor, verificarea dreptului pe fiecare operație și pe fiecare obiect, interogări
  parametrizate, fără date sensibile în răspunsuri sau loguri. Politica pentru CORS, cookie și
  erori se documentează în `security.md`.
- **Interfață:** aplicație cu o singură pagină (SPA), utilizabilă și pe ecran de telefon. Paginile
  care încarcă date arată starea de încărcare, eroarea (cu posibilitatea de a încerca din nou) și
  lipsa rezultatelor. Paginile de administrare apar doar adminului.
- **Producție:** serverul livrează și interfața construită, de pe o singură origine. Detaliile sunt
  în `README.md` și `security.md`.
- **Erori:** un singur format pentru toate erorile; o eroare neașteptată răspunde 500 fără
  detalii interne.
- **Volum:** minimum 100.000 de înregistrări generate reproductibil (seed cu valoare fixă).
- **Performanță:** ipotezele de sarcină, obiectivele de latență și rezultatele testului de încărcare
  sunt în `capacity.md`.
- **Reproductibilitate:** instalare, migrări, seed, rulare, teste și pornire în producție cu
  comenzile din `README.md`.
