import { describe, expect, it } from 'vitest';
import { accessFor, collectRoutes, menuFor } from './routing.js';

const page = 'pagina';
const analyst = { id: 2, email: 'ana@example.com', role: 'analyst' };
const admin = { id: 1, email: 'admin@example.com', role: 'admin' };

const mod = (routes) => ({ default: routes });

describe('collectRoutes', () => {
  it('adună paginile tuturor zonelor și notează zona fiecăreia', () => {
    const { routes, errors } = collectRoutes({
      '../features/datasets/routes.jsx': mod([
        { path: '/datasets', element: page, label: 'Seturi' },
      ]),
      '../features/auth/routes.jsx': mod([{ path: '/login', element: page, public: true }]),
    });

    expect(errors).toEqual([]);
    expect(routes.map((route) => [route.feature, route.path])).toEqual([
      ['auth', '/login'],
      ['datasets', '/datasets'],
    ]);
  });

  it('parcurge zonele în ordine alfabetică, indiferent de ordinea primită', () => {
    const a = collectRoutes({
      '../features/b/routes.jsx': mod([{ path: '/b', element: page }]),
      '../features/a/routes.jsx': mod([{ path: '/a', element: page }]),
    });
    expect(a.routes.map((route) => route.path)).toEqual(['/a', '/b']);
  });

  it('o zonă fără tablou exportat e raportată, iar celelalte merg mai departe', () => {
    const { routes, errors } = collectRoutes({
      '../features/stricat/routes.jsx': { default: { path: '/x' } },
      '../features/bun/routes.jsx': mod([{ path: '/bun', element: page }]),
    });

    expect(routes.map((route) => route.path)).toEqual(['/bun']);
    expect(errors).toEqual(['stricat: routes.jsx trebuie să exporte default un tablou de pagini']);
  });

  it.each([
    ['nu este obiect', null, 'nu este un obiect'],
    ['path lipsă', { element: page }, 'path trebuie'],
    ['path fără „/”', { path: 'datasets', element: page }, 'path trebuie'],
    ['element lipsă', { path: '/x' }, 'lipsește element'],
    ['label gol', { path: '/x', element: page, label: '  ' }, 'label trebuie'],
    ['rol necunoscut', { path: '/x', element: page, role: 'root' }, 'role necunoscut: root'],
  ])('sare peste o pagină greșită: %s', (_name, route, message) => {
    const { routes, errors } = collectRoutes({ '../features/z/routes.jsx': mod([route]) });

    expect(routes).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('z, pagina 1');
    expect(errors[0]).toContain(message);
  });

  it('nu lasă o zonă să ocupe prima pagină sau pagina 404 a cadrului', () => {
    const { routes, errors } = collectRoutes({
      '../features/z/routes.jsx': mod([
        { path: '/', element: page },
        { path: '*', element: page },
      ]),
    });

    expect(routes).toEqual([]);
    expect(errors[0]).toBe('z, pagina 1: adresa / este rezervată cadrului');
    expect(errors[1]).toContain('z, pagina 2: path trebuie');
  });

  it('o adresă folosită de două zone rămâne la prima, iar a doua e raportată', () => {
    const { routes, errors } = collectRoutes({
      '../features/a/routes.jsx': mod([{ path: '/comun', element: 'A' }]),
      '../features/b/routes.jsx': mod([{ path: '/comun', element: 'B' }]),
    });

    expect(routes).toHaveLength(1);
    expect(routes[0]).toMatchObject({ feature: 'a', element: 'A' });
    expect(errors).toEqual(['b, pagina 1: adresa /comun este deja folosită de a']);
  });

  it('nu modifică obiectele primite de la zone', () => {
    const route = { path: '/x', element: page };
    collectRoutes({ '../features/z/routes.jsx': mod([route]) });
    expect(route).toEqual({ path: '/x', element: page });
  });
});

describe('accessFor', () => {
  const regular = { path: '/datasets' };
  const adminOnly = { path: '/admin/users', role: 'admin' };
  const analystOnly = { path: '/analize', role: 'analyst' };
  const open = { path: '/login', public: true };

  it('trimite la login un utilizator neautentificat, pe orice pagină care nu e publică', () => {
    expect(accessFor(regular, null)).toBe('login');
    expect(accessFor(adminOnly, null)).toBe('login');
  });

  it('paginile publice se văd și fără autentificare', () => {
    expect(accessFor(open, null)).toBe('show');
    expect(accessFor(open, analyst)).toBe('show');
  });

  it('analistul vede paginile obișnuite, dar primește „acces interzis” pe cele de admin', () => {
    expect(accessFor(regular, analyst)).toBe('show');
    expect(accessFor(analystOnly, analyst)).toBe('show');
    expect(accessFor(adminOnly, analyst)).toBe('forbidden');
  });

  it('adminul vede toate paginile', () => {
    expect(accessFor(regular, admin)).toBe('show');
    expect(accessFor(adminOnly, admin)).toBe('show');
    expect(accessFor(analystOnly, admin)).toBe('show');
  });
});

describe('menuFor', () => {
  const routes = [
    { path: '/admin/datasets', element: page, label: 'Administrare seturi', role: 'admin' },
    { path: '/datasets', element: page, label: 'Seturi de date' },
    { path: '/datasets/:id', element: page },
    { path: '/login', element: page, label: 'Autentificare', public: true },
    { path: '/analyses', element: page, label: 'Analize' },
  ];

  it('analistul vede doar paginile obișnuite cu label, în ordinea zonelor', () => {
    expect(menuFor(routes, analyst).map((item) => item.path)).toEqual(['/datasets', '/analyses']);
  });

  it('adminul vede paginile obișnuite, apoi pe cele de admin', () => {
    expect(menuFor(routes, admin)).toEqual([
      { path: '/datasets', label: 'Seturi de date', role: undefined },
      { path: '/analyses', label: 'Analize', role: undefined },
      { path: '/admin/datasets', label: 'Administrare seturi', role: 'admin' },
    ]);
  });

  it('neautentificat, meniul are doar paginile publice', () => {
    expect(menuFor(routes, null).map((item) => item.path)).toEqual(['/login']);
  });

  it('o pagină fără label nu apare niciodată în meniu', () => {
    for (const user of [null, analyst, admin]) {
      expect(menuFor(routes, user).some((item) => item.path === '/datasets/:id')).toBe(false);
    }
  });
});
