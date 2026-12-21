import { collectRoutes } from './routing.js';

// Vite găsește la build toate fișierele features/*/routes.jsx. O zonă nouă își adaugă paginile
// doar în propriul routes.jsx; nimeni nu modifică fișierele cadrului.
const modules = import.meta.glob('../features/*/routes.jsx', { eager: true });

const { routes, errors } = collectRoutes(modules);

// O greșeală într-o zonă nu oprește restul aplicației; apare în consolă, ca să fie văzută.
for (const error of errors) console.error(`[rute] ${error}`);

export const featureRoutes = routes;
