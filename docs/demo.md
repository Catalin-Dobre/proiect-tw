# Demonstrație

Scenariul de prezentare a aplicației, în modul producție, pe un singur calculator. Fiecare membru
al echipei își prezintă zona; secțiunile se pot parcurge și separat.

## Pregătire

Dependențele și `server/.env` se pregătesc ca în [README](../README.md#pornire-rapidă). Comenzile
sunt pentru PowerShell; variantele pentru bash sunt în README.

**1. O bază de date curată**, din `server/`, cu serverul oprit. Comanda șterge toate datele locale și
le creează din nou:

```powershell
Remove-Item app.sqlite* -ErrorAction SilentlyContinue
npm run db:migrate
npm run db:seed
```

**2. Interfața construită**, din `client/`:

```powershell
npm run build
```

**3. Cursurile valutare.** Implicit vin de la serviciul public Frankfurter, deci e nevoie de internet.
Fără internet se pornește simulatorul local, într-un terminal separat, din `server/`:

```powershell
node src/modules/integrations/simulatorServer.js
```

iar în terminalul în care va porni serverul:

```powershell
$env:RATES_API_URL='http://localhost:4010'
```

**4. Serverul în producție**, din `server/`:

```powershell
$env:NODE_ENV='production'; npm start
```

Aplicația este la http://localhost:3000. Verificare rapidă: http://localhost:3000/api/health răspunde
`{"data":{"status":"ok","database":"ok"}}`.

### Conturi

Toate au parola din `SEED_PASSWORD` (`server/.env`).

| Email               | Rol           | Folosit pentru                         |
| ------------------- | ------------- | -------------------------------------- |
| `ana@example.com`   | analist       | explorare, export, trimiterea analizei |
| `bob@example.com`   | analist       | schimbarea rolului                     |
| `admin@example.com` | administrator | utilizatori, revizuire, seturi de date |

E mai simplu cu două ferestre: una obișnuită pentru analist și una privată (incognito) pentru
administrator, ca să nu fie nevoie de deconectare între pași.

### Date

| Set de date                | Înregistrări | Monedă |
| -------------------------- | ------------ | ------ |
| `Vanzari retail 2023-2025` | 100.000      | RON    |
| `Vanzari retail - set mic` | 20.000       | EUR    |

Datele sunt sintetice și generate cu seed fix, deci sunt aceleași pe orice calculator.

## Catalin: conturi, drepturi și administrare

**Ce arată:** autentificarea, drepturile verificate pe server, coada de revizuire, modul producție.

### Cont nou și acces interzis

1. Se deschide http://localhost:3000. Fără sesiune, aplicația trimite la „Autentificare”.
2. „Creează un cont”: o parolă de 3 caractere este refuzată, cu mesaj lângă câmp. Cu date corecte,
   contul se creează și emailul apare completat pe pagina de login.
3. După autentificare, antetul arată emailul și rolul „analist”, iar meniul nu are pagini de
   administrare.
4. Se scrie direct adresa http://localhost:3000/admin/users → „Acces interzis”.
5. Interfața doar ascunde pagina; dreptul îl verifică serverul. http://localhost:3000/api/users,
   deschis în același browser, răspunde `FORBIDDEN` (403).

### Schimbarea rolului

1. În fereastra privată se intră ca `admin@example.com` → „Utilizatori”.
2. Se caută `bob@` → „Fă administrator”. În dreptul propriului cont nu există buton: un administrator
   nu își poate schimba singur rolul, ca să nu rămână aplicația fără administrator.
3. Rolul se citește din baza de date la fiecare cerere, deci se aplică imediat, fără un nou login.
4. „Retrogradează la analist” aduce contul la loc.

### Revizuirea unei analize

Este nevoie de o analiză trimisă spre publicare. O trimite `ana@example.com`; prin API, din consola
browserului (F12), autentificată în aplicație:

```js
const send = async (url, body) =>
  (
    await (
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    ).json()
  ).data;
const [dataset] = (await (await fetch('/api/datasets')).json()).data;
for (const name of ['Venit pe regiuni', 'Vânzări online']) {
  const config = { filters: {}, groupBy: 'region', metric: 'revenue', chartType: 'bar' };
  const draft = await send('/api/analyses', { name, datasetId: dataset.id, config });
  await send(`/api/analyses/${draft.id}/transitions`, { action: 'submit', version: draft.version });
}
```

1. Administratorul deschide „Revizuire analize”: apar cele două analize, cu proprietarul, setul de
   date și calculul descris în cuvinte.
2. „Publică” pe prima: iese din coadă și devine vizibilă tuturor analiștilor.
3. „Respinge” pe a doua, fără motiv: nu se poate. Cu un motiv scris, analiza se întoarce la autor.
4. **Conflict de versiuni:** cu o altă analiză trimisă, coada se deschide în două file ale
   administratorului. Analiza se publică în prima filă, apoi și în a doua: serverul răspunde 409, iar
   pagina cere reîncărcarea listei, în loc să aplice decizia de două ori.

### Deconectare

„Deconectare” duce la login. http://localhost:3000/api/auth/me răspunde apoi 401.

**De arătat în cod:** `server/src/middleware/auth.js`, `server/src/middleware/serveClient.js`,
`client/src/app/`, testul `client/e2e/auth.spec.js`. **Documente:** [`security.md`](security.md),
[`coverage.md`](coverage.md).

## Vali: explorarea datelor și pachetul DBP

**Ce arată:** lucrul cu 100.000 de înregistrări fără ca ele să fie încărcate toate în browser,
indexurile și capacitatea măsurată.

### Explorare

1. Ca `ana@example.com`: „Seturi de date” → `Vanzari retail 2023-2025`.
2. Filtre: regiunea „Vest”, categoria „Electronice”, un interval de date → „Aplică filtrele”.
   Tabelul și graficul se schimbă împreună.
3. „Următoarea →” de câteva ori, apoi „← Anterioara”. În tab-ul Network, fiecare cerere are un `cursor`
   și întoarce o singură pagină.
4. La „Agregări”: grupare pe „Lună”, apoi pe „Regiune”, și indicatorul „Număr de înregistrări”.

### Export

1. „Descarcă CSV” cu moneda setului: fișierul conține exact rândurile filtrate.
2. Cu moneda „EUR”: sumele originale rămân, iar lângă ele apar suma convertită, cursul și data lui.
3. **Serviciul de cursuri căzut:** se repornește serverul cu
   `$env:RATES_API_URL='http://localhost:4999'` (o adresă la care nu răspunde nimeni). Exportul în
   „EUR” merge mai departe, cu cursul din cache. Exportul în „GBP”, o monedă necerută până acum, dă un
   mesaj de eroare, nu un fișier cu sume greșite.

### Administrarea seturilor

Ca `admin@example.com`, „Administrare seturi”: un set nou, editarea lui și ștergerea cu confirmare.
Setul folosit de analizele de mai sus nu se poate șterge (409).

### Pachetul DBP

Benchmark-ul se rulează cu `node --expose-gc scripts/bench/dbp.js`, din `server/`, sau se arată
ultima rulare: [`dbp-latest.md`](../server/scripts/bench/results/dbp-latest.md), cu planurile de
execuție și timpii dinainte și de după indexuri. Rezultatele testului de încărcare sunt în
[`capacity.md`](capacity.md#rezultate-m3).

**De arătat în cod:** `server/src/modules/datasets/`, `server/migrations/`, testul
`client/e2e/explore.spec.js`. **Documente:** [`packages/dbp.md`](packages/dbp.md),
[ADR 0001](adr/0001-dbp-indexuri-acoperitoare-si-paginare-cu-cursor.md).

## Alexandru: analizele salvate și pachetul WRK

Secțiunea se completează odată cu paginile de analize și cu Web Worker-ul.

## Dacă ceva nu merge

| Problemă                                              | Rezolvare                                                                               |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| „Interfața nu este construită” la pornirea serverului | `npm run build` în `client/`                                                            |
| „Conturile de test nu se creează în producție”        | `Remove-Item Env:NODE_ENV`, apoi din nou `npm run db:seed`                              |
| `FOREIGN KEY constraint failed` la seed               | Există analize pe seturi: se reface baza de la pasul 1 din pregătire                    |
| Portul 3000 este ocupat (`EADDRINUSE`)                | `$env:PORT='3001'` înainte de pornire                                                   |
| Prea multe încercări de autentificare (429)           | După 10 parole greșite se așteaptă 15 minute sau se repornește serverul                 |
| Exportul în altă monedă dă eroare                     | Serviciul de cursuri nu răspunde: se pornește simulatorul local (pasul 3 din pregătire) |
