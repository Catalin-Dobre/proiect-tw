# Securitate

Politica de securitate a backendului: autentificare, sesiune, autorizare, CORS, validare,
erori și secrete. Criteriile de acceptare corespunzătoare sunt în
[`requirements.md`](requirements.md) (F3, F5), iar testele în `server/tests/auth/` și
`server/tests/users/`.

## Parole

- Se salvează doar hash-ul **bcrypt** (`bcryptjs`, implementare JavaScript, fără compilare pe
  Windows), cu cost 12 (`BCRYPT_ROUNDS`, între 10 și 15). În teste costul e 4, ca testele să
  fie rapide.
- Lungime: minimum 8 caractere, maximum **72 de octeți** în UTF-8. bcrypt folosește doar primii
  72 de octeți și ignoră restul fără eroare, deci fără această limită două parole diferite
  care încep la fel ar avea același hash. La login, o parolă de peste 72 de octeți este
  respinsă (401), chiar dacă începutul ei se potrivește.
- **Același răspuns și aceeași durată** la email inexistent și la parolă greșită: 401 cu același
  mesaj, iar pentru un email inexistent se face o comparație bcrypt cu un hash fictiv. Fără ea,
  un email inexistent ar primi răspuns instant, iar unul existent după ~200 ms (costul 12), deci
  s-ar putea afla ce conturi există. Testul verifică faptul că fiecare cale face exact o
  comparație bcrypt.

## Sesiune: JWT într-un cookie

| Proprietate | Valoare                           | Motiv                                                                 |
| ----------- | --------------------------------- | --------------------------------------------------------------------- |
| Conținut    | doar id-ul utilizatorului (`sub`) | Rolul se citește din baza de date la fiecare cerere (vezi Autorizare) |
| Semnătură   | HS256, cu `JWT_SECRET`            | Algoritmul e fixat la verificare; `alg: none` e respins               |
| Expirare    | `SESSION_HOURS` (implicit 8 ore)  | Același termen pentru token și pentru cookie                          |
| `HttpOnly`  | da                                | JavaScript-ul din pagină nu poate citi tokenul (protecție la XSS)     |
| `SameSite`  | `Strict`                          | Cookie-ul nu pleacă la cereri pornite de pe alt site (protecție CSRF) |
| `Secure`    | doar în producție                 | În producție cookie-ul circulă doar prin HTTPS                        |
| `Path`      | `/api`                            | Nu se trimite la cererile pentru fișierele frontendului               |

Am ales cookie-ul în locul unui header `Authorization: Bearer`, pentru că un token păstrat în
`localStorage` poate fi citit de orice script injectat în pagină. Frontendul trimite cererile
cu `credentials: 'include'`, pe aceeași origine: în dezvoltare prin proxy-ul Vite, în producție
pentru că Express servește și interfața (vezi „Modul producție”).

**Deconectarea** (`POST /api/auth/logout`) șterge cookie-ul din browser. Tokenul nu este
revocat pe server: cine l-ar fi copiat înainte îl poate folosi până la expirare. Riscul e
limitat de `HttpOnly`, de durata scurtă și de faptul că un cont șters nu mai este acceptat.

## Autorizare

- `requireAuth` verifică tokenul și **încarcă utilizatorul din baza de date** la fiecare cerere.
  Un admin retrogradat pierde drepturile la următoarea cerere, iar tokenul unui cont șters nu
  mai e acceptat (401).
- `requireRole('admin')` verifică rolul (403 dacă nu se potrivește).
- `assertOwnerOrAdmin(user, ownerId)` (`src/utils/ownership.js`) verifică dreptul pe un obiect
  anume; se apelează în serviciu, după încărcarea obiectului.
- O resursă pe care utilizatorul nu are voie s-o vadă răspunde 404, nu 403, ca să nu se afle că
  există.
- Un admin nu își poate schimba propriul rol (409), deci există mereu cel puțin un admin.

## Limitarea încercărilor de login

Cel mult 10 încercări eșuate la 15 minute de la aceeași adresă IP, apoi 429 `RATE_LIMITED`.
Încercările reușite nu se numără. Limitatorul ține evidența în memorie: se golește la
repornirea serverului și numără pe IP, deci mai mulți utilizatori din spatele aceleiași adrese
împart limita.

## CORS și antete HTTP

- CORS permite cereri cu cookie doar de la `CLIENT_ORIGIN` (implicit `http://localhost:5173`,
  frontendul Vite). Altă origine nu primește antetele CORS, deci browserul blochează răspunsul.
- `helmet` adaugă antetele standard de securitate (`Content-Security-Policy`,
  `X-Content-Type-Options: nosniff`, `Strict-Transport-Security` etc.). `X-Powered-By` e dezactivat.

## Modul producție

Cu `NODE_ENV=production`, același server Express livrează și interfața construită
(`npm run build` în `client/`, folderul `client/dist` sau cel din `CLIENT_DIST`).

- **O singură origine.** Interfața și API-ul vin de la aceeași adresă (de exemplu
  `http://localhost:3000`), deci cererile către `/api` nu mai sunt între origini diferite: CORS
  nu intervine, iar cookie-ul `SameSite=Strict` se trimite normal. `CLIENT_ORIGIN` contează doar
  în dezvoltare, când interfața vine de la Vite.
- **Cookie-ul `Secure`.** Se trimite doar prin HTTPS. Browserele tratează `http://localhost` ca
  origine sigură, deci demonstrația locală merge fără certificat (verificat: login, sesiune,
  deconectare). Pe o gazdă publică e nevoie de HTTPS.
- **Antetele `helmet` se aplică și paginilor interfeței.** CSP-ul permite doar scripturile
  proprii (`script-src 'self'`); build-ul Vite nu conține scripturi inline. Stilurile puse direct
  pe elemente (de exemplu de grafice) sunt permise de `style-src 'unsafe-inline'`, valoarea
  implicită din `helmet`.
- **`/api` rămâne JSON.** O adresă necunoscută sub `/api` răspunde 404 JSON. Doar celelalte cereri
  GET primesc `index.html`, iar un fișier lipsă (de exemplu un asset vechi) primește 404, nu
  pagina aplicației.
- **Drepturile rămân pe server.** Rolurile din interfață decid doar ce se afișează (meniul,
  pagina „Acces interzis”); fiecare cerere este verificată de server, la fel ca în dezvoltare.
- Serverul refuză să pornească în producție dacă interfața nu este construită.

Testele sunt în `server/tests/core/serveClient.test.js`.

## Validarea intrărilor

- Corpurile cererilor și parametrii din rută se validează cu **zod**, cu obiecte stricte: un câmp
  necunoscut produce 400, nu este ignorat. Astfel, de exemplu, nimeni nu își poate alege rolul
  la înregistrare.
- Emailul se curăță (fără spații, cu litere mici) înainte de salvare și căutare; unicitatea
  ignoră oricum majusculele (`COLLATE NOCASE` în baza de date).
- Corpul JSON e limitat la 100 KB.
- Accesul la baza de date trece prin Sequelize sau prin interogări cu parametri (`?`), niciodată
  prin text concatenat.

## Erori și loguri

- Toate erorile au formatul comun din [`architecture.md`](architecture.md).
- O eroare neașteptată răspunde 500 cu un mesaj generic; detaliile ajung doar în logul
  serverului.
- Sequelize nu scrie SQL în loguri. Parolele, hash-urile și tokenurile nu apar în răspunsuri
  (un utilizator iese din server doar prin `toPublicUser`) și nu sunt logate.

## Secrete

- Secretele stau doar în `server/.env`, care nu se urcă pe git. `.env.example` conține doar
  numele variabilelor, fără valori reale.
- Serverul nu pornește fără `JWT_SECRET` de minimum 32 de caractere.
- Conturile de test (`npm run db:seed`) primesc parola din `SEED_PASSWORD` și nu se pot crea în
  producție.
