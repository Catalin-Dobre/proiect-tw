# Utilizarea AI

Cerință din specificația generală (secțiunea 8): un rezumat al instrumentelor AI folosite și
câte un caz tehnic semnificativ pentru fiecare student (cerință, intervenția agentului,
inspecție, defect/limitare sau verificare, remediere, rezultat).

## Rezumatul instrumentelor folosite de echipă

| Membru    | Instrument                        | Folosit pentru                                                                      |
| --------- | --------------------------------- | ----------------------------------------------------------------------------------- |
| Catalin   | Claude Code (model Claude Opus)   | Scheletul backend, autentificarea și rolurile, testele și verificarea lor           |
| Vali      | Claude Code (model Claude Opus)   | Seed-ul, API-ul pentru seturi de date, benchmark-ul DBP, testele și verificarea lor |
| Alexandru | Claude Code (model Claude Opus)   | Analize, stări, integrare externă, teste, documente                                 |

Mod de lucru: agentul propune modificările pe un branch separat; fiecare membru inspectează
diferențele, rulează testele și comenzile, apoi integrează prin pull request revizuit de un
coleg.

Reguli comune pentru tot grupul: toți trei am lucrat cu `CLAUDE.md` din repozitoriu, care
impune zonele fiecăruia (fiecare modifică doar fișierele zonei lui și descrie schimbările
necesare în fișierele celorlalți), schimbările de schemă și de contract doar prin
`docs/architecture.md`, nicio parolă sau cheie în cod sau în răspunsuri, și rularea testelor
înainte ca o sarcină să fie considerată gata. Toți trei am folosit Claude Code. Fiecare student a verificat el însuși ce a produs
agentul, rulând comenzile și testele (`npm install`, `npm test`, `npm run dev`), și a cerut
explicații despre cod, ca să poată justifica fiecare parte la susținere.

## Cazuri tehnice individuale

### Catalin: autentificarea trecea toate testele, dar nu ascundea ce conturi există

**Cerință.** Autentificarea din M2 (`docs/requirements.md`, F5.4): la login, un email
inexistent și o parolă greșită trebuie să primească același răspuns, ca un atacator să nu poată
afla ce adrese au cont. Parolele se salvează cu bcrypt, cu cost 12.

**Intervenția agentului.** Agentul a scris modulul de autentificare (înregistrare, login,
logout, `/me`, JWT în cookie `httpOnly`, `requireAuth`, `requireRole`, gestionarea
rolurilor) și 61 de teste de unitate și integrare. Pentru F5.4, codul făcea și pentru un email
inexistent o comparație bcrypt cu un hash fictiv, iar testul verifica faptul că cele două
răspunsuri 401 sunt identice. Toate testele treceau din prima.

**Inspecție și verificare.** Pentru că totul trecea din prima, am verificat dacă testele chiar
prind greșelile: am stricat pe rând câte o regulă din cod (testare prin mutații) și am urmărit
dacă pică vreun test. Am stricat trei reguli:

- limita de 72 de octeți a parolei;
- citirea rolului din baza de date la fiecare cerere;
- comparația bcrypt făcută pentru emailurile inexistente.

**Defect găsit.** Primele două mutații au fost prinse de teste, a treia nu: fără comparația
fictivă, toate cele 61 de teste treceau în continuare. Testul compara doar conținutul
răspunsurilor, nu și durata lor. Am măsurat diferența: la costul 12, o comparație bcrypt durează
~206 ms. Fără ea, un email inexistent ar fi primit răspuns aproape instant, iar unul existent
după ~200 ms, deci lista de conturi s-ar fi putut afla doar din timpii de răspuns. Un test pe
durată nu ar fi ajutat: în teste costul e 4 (~1 ms), ca să ruleze repede, iar diferența se
pierde în zgomot.

Tot la verificare am confirmat că `bcryptjs` folosește doar primii 72 de octeți ai parolei,
fără eroare: parola `'a' × 72 + 'XYZ'` era acceptată pentru hash-ul lui `'a' × 72`. Asta
justifică limita de 72 de octeți la înregistrare și respingerea parolelor mai lungi la login.

**Remediere.** Am adăugat un test care verifică direct comportamentul, nu durata: pe fiecare
cale de login (parolă corectă, parolă greșită, email inexistent, parolă peste 72 de octeți)
se face **exact o** comparație bcrypt (`vi.spyOn(bcrypt, 'compare')`).

**Rezultat.**

- Mutația care scotea comparația fictivă este acum prinsă de două teste.
- Pe serverul real, cu costul 12, un login eșuat durează în medie 222 ms pentru un email
  existent și 219 ms pentru unul inexistent, deci durata nu mai arată ce conturi există.
- Suita a ajuns la 65 de teste. Acoperirea pe modulul de autentificare e de 98% pe instrucțiuni
  și 87% pe ramuri.
- Regula și motivul ei sunt documentate în `docs/security.md`.

**Ce am învățat.** Un test verde nu înseamnă că regula e protejată. Dacă scot regula din cod și
testele trec în continuare, ele nu o verifică. La cerințele de securitate trebuie testat și
ce face codul (aici, numărul de comparații bcrypt), nu doar ce răspunde.

### Valentin: testul pentru memoria exportului trecea chiar și cu exportul stricat

**Cerință.** Exportul CSV nu are voie să încarce tot setul de date în memorie (F4.5 din
`docs/requirements.md`). Pentru pachetul DBP trebuia să arăt și cu cifre că memoria nu crește
odată cu numărul de rânduri exportate.

**Intervenția agentului.** Agentul a scris scriptul de benchmark (`server/scripts/bench/dbp.js`).
Pe lângă timpii interogărilor, scriptul rula exportul pe setul mic (20.000 de rânduri) și pe cel
mare (100.000) și compara cât a crescut memoria în fiecare caz. Rezultatul ieșea cam 27 MB în
ambele cazuri, așa că verificarea trecea.

**Inspecție și verificare.** Faptul că valorile erau aproape identice mi s-a părut suspect, așa
că am verificat dacă testul poate pica. Am stricat intenționat exportul, ca să citească toate
rândurile dintr-o dată, adică exact greșeala pe care testul trebuia să o prindă. Testul a trecut
în continuare.

**Defect găsit.** Scriptul măsura memoria fără să aștepte curățarea ei. Node nu eliberează
imediat memoria nefolosită, ci din când în când, așa că cei ~27 MB arătau doar când are loc
curățarea, nu cât păstrează efectiv exportul. În plus, pragul ales era prea permisiv: și cu
exportul stricat, memoria doar se dubla, iar pragul accepta o dublare.

**Remediere.** Am cerut ca scriptul să forțeze curățarea memoriei după fiecare lot de rânduri și
să măsoare doar ce rămâne ocupat. Pragul l-am făcut mai strict: setul mare are voie să ocupe cel
mult cu 2 MB mai mult decât cel mic. Dacă scriptul e pornit fără opțiunea care permite această
curățare (`--expose-gc`), se oprește cu un mesaj, în loc să dea un rezultat greșit.

**Rezultat.** Cu exportul corect, memoria rămâne sub 0,3 MB, indiferent dacă export 20.000 sau
100.000 de rânduri. Cu exportul stricat, ajunge la 25 MB pentru 100.000 de rânduri, iar acum
testul pică, așa cum trebuie. Am verificat și pe serverul pornit: exportul complet al celor
100.000 de rânduri a crescut memoria cu doar 0,2 MB.

**Ce am învățat.** Nu e suficient ca un test să treacă; trebuie să știu că ar pica dacă codul ar
fi greșit. Cel mai simplu mod de a afla asta e să stric codul intenționat și să văd ce se
întâmplă. Am mai întâlnit aceeași problemă la un test pentru exportul în altă monedă, care trecea
dintr-un motiv greșit, și l-am corectat la fel.

### Alexandru: un test de concurență care nu putea trece pe baza de date din teste

**Cerință.** Un dublu-click pe „Publică” sau două cereri simultane pe aceeași analiză nu
trebuie să producă două tranziții. Regula din `docs/architecture.md`: dacă `version` nu mai
este cea curentă, răspunsul este 409. Serviciul trebuie să garanteze asta, iar un test
automat trebuie să o dovedească.

**Intervenția agentului.** Agentul a scris serviciul pentru tranziții (`analysisService.js`):
citește analiza, verifică regulile, apoi, într-o tranzacție, face
`UPDATE analyses SET status, version = version + 1 WHERE id AND version AND status`
și adaugă rândul în `analysis_transitions`. Dacă `UPDATE` nu modifică niciun rând, cererea a
pierdut cursa și primește 409. Pentru verificare a scris testul „două cereri trimise deodată
cu aceeași versiune: doar una reușește”: cu `Promise.allSettled`, o cerere `publish` și una
`reject` pe aceeași analiză, așteptând exact un succes.

**Inspecție și verificare.** Din 69 de teste ale serviciului, 68 treceau. Testul de
concurență a eșuat, dar nu cu 409 la una dintre cereri: **ambele** cereri au eșuat, cu
`SQLITE_ERROR: cannot commit - no transaction is active`, iar aserțiunea a văzut zero
succese în loc de unul. Testul secvențial echivalent (a doua cerere, cu versiunea veche,
trimisă după prima) trecea, deci logica serviciului era corectă. Am căutat cauza în
configurarea testelor.

**Defect găsit.** Baza de date din teste este SQLite în memorie, iar Sequelize folosește
pentru ea o singură conexiune, comună tuturor cererilor. Două tranzacții gestionate care
rulează deodată se amestecă pe aceeași conexiune: una închide tranzacția celeilalte. Eroarea
nu venea din codul aplicației, ci din modul în care era scris testul. Cu această bază de
date, un test cu cereri cu adevărat paralele nu poate verifica nimic.

**Remediere.** Un test care ar fi trecut fără să dovedească nimic (de exemplu rulând doar
una dintre cereri) nu ar fi ajutat. Testul a fost înlocuit cu patru teste deterministe care simulează cursa: serviciul primește o copie veche a rândului (la
citire), iar între citire și scriere analiza este modificată de „cealaltă cerere”. Sunt
acoperite tranziția, editarea, editarea după trimitere și ștergerea. În fiecare caz,
pierzătorul primește 409, iar baza de date rămâne cum a lăsat-o câștigătorul (starea, numele,
rândul analizei, iar la tranziție și istoricul).

**Rezultat.** Suita are 72 de teste de serviciu, toate trec, iar regula „doar una reușește”
este verificată pe fiecare operație care o folosește. Limita este documentată în
`docs/testing.md`: concurența reală, cu cereri paralele pe un fișier SQLite, nu este acoperită
de testele din memorie; se verifică la testul de încărcare din M3 (scenariul „dublu-click pe
o tranziție, 20 de utilizatori”, din `docs/capacity.md`).

**Ce am învățat.** Când un test eșuează, primul pas este să stabilești dacă greșește codul sau
testul. Un test pentru concurență trebuie să ruleze pe un mediu care chiar permite
concurență, altfel îl rescriem pentru ce poate dovedi mediul și spunem deschis ce a rămas
neverificat. Încrederea în regulă vine din garanția bazei de date (actualizarea condiționată
atomică), iar testele dovedesc ce se întâmplă când cursa este pierdută.