# Client

React + Vite, JavaScript (fără TypeScript). Interfața completă vine la M3; acum este doar scheletul, care apelează `GET /api/health` al serverului.

## Pornire

Într-un terminal, serverul (din `server/`): `npm run dev`.
În altul, clientul (din `client/`):

```
npm install
npm run dev
```

Deschide http://localhost:5173. Pagina trebuie să arate „Server: ok, baza de date: ok”.

Dacă serverul rulează pe alt port decât 3000, pornește clientul cu `API_TARGET=http://localhost:PORT npm run dev` (în PowerShell: `$env:API_TARGET="http://localhost:PORT"; npm run dev`).

## Comenzi

| Comandă | Ce face |
|---|---|
| `npm run dev` | Server de dezvoltare, cu proxy `/api` către server |
| `npm run build` | Construiește versiunea pentru producție în `dist/` |
| `npm test` | Teste Vitest pentru clientul HTTP (`src/api/client.js`) |

## Structură

- `src/api/client.js`: singurul loc care face cereri HTTP; transformă erorile serverului în `ApiError`.
- `src/App.jsx`: pagina de pornire.
