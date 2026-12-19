# Utilizarea AI

Cerință din specificația generală (secțiunea 8): un rezumat al instrumentelor AI folosite și
câte un caz tehnic semnificativ pentru fiecare student (cerință, intervenția agentului,
inspecție, defect/limitare sau verificare, remediere, rezultat).

## Rezumatul instrumentelor folosite de echipă

> De completat de Alexandru (sarcina comună din împărțirea muncii). Fiecare membru își trece mai
> jos instrumentele și modul de lucru.

| Membru  | Instrument                      | Folosit pentru                                                            |
| ------- | ------------------------------- | ------------------------------------------------------------------------- |
| Catalin | Claude Code (model Claude Opus) | Scheletul backend, autentificarea și rolurile, testele și verificarea lor |

Mod de lucru: agentul propune modificările pe un branch separat; fiecare membru inspectează
diferențele, rulează testele și comenzile, apoi integrează prin pull request revizuit de un
coleg.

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
