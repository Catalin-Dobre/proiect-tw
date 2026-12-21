// Regulile cadrului pentru paginile zonelor, fără React și fără Vite, ca să se poată testa direct.
//
// Fiecare zonă exportă din features/<zona>/routes.jsx un tablou de obiecte:
//   { path, element, label?, role?, public? }
// - path: adresa paginii, începe cu „/”; poate avea parametri (ex. /datasets/:id).
// - element: componenta afișată.
// - label: textul din meniu; o pagină fără label nu apare în meniu.
// - role: 'admin' pentru paginile adminului; lipsă = orice utilizator autentificat.
// - public: true pentru paginile deschise fără autentificare (login, înregistrare).
// Rolul din interfață decide doar ce se afișează. Dreptul real îl verifică serverul.

export const ROLES = Object.freeze(['analyst', 'admin']);
export const LOGIN_PATH = '/login';

// Prima pagină e a cadrului. Pagina 404 („*”) e respinsă deja: nu începe cu „/”.
const RESERVED_PATHS = new Set(['/']);

const featureName = (key) => key.match(/features\/([^/]+)\//)?.[1] ?? key;

/**
 * Adună paginile tuturor zonelor din rezultatul lui import.meta.glob (cheie → modul).
 * O pagină greșită nu oprește aplicația: se sare peste ea, iar motivul ajunge în `errors`.
 * Zonele se parcurg în ordinea alfabetică a numelui, ca meniul să fie mereu același.
 */
export function collectRoutes(modules) {
  const routes = [];
  const errors = [];
  const seen = new Map();

  for (const key of Object.keys(modules).sort()) {
    const feature = featureName(key);
    const list = modules[key]?.default;

    if (!Array.isArray(list)) {
      errors.push(`${feature}: routes.jsx trebuie să exporte default un tablou de pagini`);
      continue;
    }

    list.forEach((route, index) => {
      const where = `${feature}, pagina ${index + 1}`;
      const problem = routeProblem(route);
      if (problem) {
        errors.push(`${where}: ${problem}`);
        return;
      }
      if (RESERVED_PATHS.has(route.path)) {
        errors.push(`${where}: adresa ${route.path} este rezervată cadrului`);
        return;
      }
      if (seen.has(route.path)) {
        errors.push(`${where}: adresa ${route.path} este deja folosită de ${seen.get(route.path)}`);
        return;
      }
      seen.set(route.path, feature);
      routes.push({ ...route, feature });
    });
  }

  return { routes, errors };
}

function routeProblem(route) {
  if (!route || typeof route !== 'object') return 'nu este un obiect';
  if (typeof route.path !== 'string' || !route.path.startsWith('/')) {
    return 'path trebuie să fie un text care începe cu „/”';
  }
  if (route.element === undefined || route.element === null) return 'lipsește element';
  if (route.label !== undefined && (typeof route.label !== 'string' || !route.label.trim())) {
    return 'label trebuie să fie un text nevid';
  }
  if (route.role !== undefined && !ROLES.includes(route.role)) {
    return `role necunoscut: ${route.role} (se acceptă ${ROLES.join(', ')} sau lipsă)`;
  }
  return null;
}

/**
 * Ce face cadrul când cineva deschide o pagină:
 * - 'show': pagina se afișează;
 * - 'login': utilizatorul nu e autentificat și e trimis la login;
 * - 'forbidden': e autentificat, dar pagina e a altui rol.
 * Adminul are acces la toate paginile.
 */
export function accessFor(route, user) {
  if (route.public) return 'show';
  if (!user) return 'login';
  if (route.role && route.role !== user.role && user.role !== 'admin') return 'forbidden';
  return 'show';
}

/**
 * Meniul pentru utilizatorul dat: doar paginile cu label pe care le poate deschide.
 * Autentificat: paginile obișnuite, apoi cele de admin. Neautentificat: doar cele publice.
 */
export function menuFor(routes, user) {
  const visible = routes.filter((route) => {
    if (!route.label) return false;
    if (!user) return route.public === true;
    return !route.public && accessFor(route, user) === 'show';
  });
  const regular = visible.filter((route) => route.role !== 'admin');
  const admin = visible.filter((route) => route.role === 'admin');
  return [...regular, ...admin].map(({ path, label, role }) => ({ path, label, role }));
}
