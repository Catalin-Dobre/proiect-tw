# Utilizarea AI

Cerință din specificația generală (secțiunea 8): un rezumat al instrumentelor AI folosite și
câte un caz tehnic semnificativ pentru fiecare student (cerință, intervenția agentului,
inspecție, defect/limitare sau verificare, remediere, rezultat).

## Rezumatul instrumentelor folosite de echipă

> De completat de Alexandru (sarcina comună din împărțirea muncii). Fiecare membru își trece mai
> jos instrumentele și modul de lucru.

| Membru  | Instrument                      | Folosit pentru                                              |
| ------- | ------------------------------- | ----------------------------------------------------------- |
| Catalin | Claude Code (model Claude Opus) | Scheletul backend, configurarea uneltelor, testele inițiale |

Mod de lucru: agentul propune modificările pe un branch separat; fiecare membru inspectează
diferențele, rulează testele și comenzile, apoi integrează prin pull request revizuit de un
coleg.

## Cazuri tehnice individuale

### Catalin: migrările `sequelize-cli` într-un proiect cu module ES, pe Node 26

**Cerință.** Scheletul executabil al backendului (M1) trebuie să ruleze migrările cu
`sequelize-cli`, din folderul `server/migrations/`, în stack-ul impus: JavaScript cu module ES
(`"type": "module"` în `package.json`) și Node.js 26 LTS.

**Intervenția agentului.** Agentul a generat scheletul: aplicația Express, conexiunea
Sequelize, middleware-ul de erori, migrarea `users` și testele. Pentru `sequelize-cli` a scris
fișierul de configurare `.sequelizerc` în stil CommonJS (`const path = require('node:path')`,
`module.exports = { ... }`), forma din documentația `sequelize-cli`.

**Inspecție și verificare.** Toate testele automate treceau, inclusiv cel al migrării, dar
acel test apelează funcțiile `up`/`down` direct, fără `sequelize-cli`. Am cerut și rularea
reală a comenzilor din README (`npm run db:migrate`, apoi `db:migrate:undo` și din nou
`db:migrate`), plus o instalare pe o copie curată a proiectului, ca la un coleg care clonează
repozitoriul.

**Defect găsit.** `npm run db:migrate` a eșuat cu
`ReferenceError: require is not defined in ES module scope`. Cauza: `.sequelizerc` nu are
extensie, iar într-un pachet cu `"type": "module"` Node 26 tratează un astfel de fișier ca
modul ES, chiar dacă `sequelize-cli` îl încarcă cu `require()`. Testele nu puteau prinde
problema, pentru că nu treceau prin `sequelize-cli`.

**Remediere.** `.sequelizerc` a fost rescris ca modul ES (`import path from 'node:path'`),
cu exportul numit `'module.exports'` (`export { options as 'module.exports' }`). Prin acest
export, `require()` primește direct obiectul de configurare. Prettier a primit o regulă ca să
știe cum să citească fișierul fără extensie.

**Rezultat.** Migrarea rulează și se anulează corect prin `sequelize-cli`; tabela `users`
este creată cu constrângerile din `docs/architecture.md`. Pe copia curată, `npm ci`, testele
(14/14) și migrarea au mers fără pași manuali. Aceeași verificare a arătat că aprobarea
scriptului de instalare al `sqlite3` (cerută de npm 11) se salvează în `package.json`
(`allowScripts`), deci colegii nu mai trebuie s-o facă manual.

**Ce am învățat.** Testele care apelează direct o funcție nu verifică și felul în care o
încarcă unealta reală. Comenzile documentate în README trebuie rulate efectiv înainte de
predare.
