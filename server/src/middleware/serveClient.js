import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';

// În producție, același server Express livrează și interfața construită (client/dist), deci
// browserul vede o singură origine: cookie-ul de sesiune merge fără CORS (docs/security.md).
//
// - fișierele din dist/ se servesc direct; cele din dist/assets/ au numele cu hash (Vite), deci
//   se pot păstra în cache un an;
// - orice altă adresă GET care nu e sub /api și nu cere un fișier primește index.html, iar
//   rutarea o face aplicația React (ex. /datasets/1, /admin/users);
// - index.html nu se păstrează în cache, ca o versiune nouă să fie văzută imediat.

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/** Adresele care arată ca un fișier (au extensie), ex. /assets/index-abc.js sau /favicon.ico. */
const looksLikeFile = (urlPath) => path.extname(urlPath) !== '';

export function serveClient(distDir) {
  const indexFile = path.join(distDir, 'index.html');
  if (!existsSync(indexFile)) {
    throw new Error(
      `Interfața nu este construită: lipsește ${indexFile}. ` +
        'Rulați „npm run build” în folderul client/ înainte de pornirea în producție.',
    );
  }

  const router = Router();

  router.use(
    express.static(distDir, {
      index: false,
      setHeaders(res, filePath) {
        const inAssets = path.relative(distDir, filePath).startsWith(`assets${path.sep}`);
        res.setHeader(
          'Cache-Control',
          inAssets ? `public, max-age=${ONE_YEAR_SECONDS}, immutable` : 'no-cache',
        );
      },
    }),
  );

  router.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path === '/api' || req.path.startsWith('/api/')) return next();
    // Un fișier care lipsește (ex. un asset vechi) primește 404, nu pagina aplicației.
    if (looksLikeFile(req.path)) return next();

    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  });

  return router;
}
