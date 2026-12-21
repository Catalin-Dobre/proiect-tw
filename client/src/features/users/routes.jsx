import UsersPage from './UsersPage.jsx';

// Pagina adminului pentru conturi. Stilurile admin- vin din cadru (app/admin.css).
export default [
  { path: '/admin/users', element: <UsersPage />, label: 'Utilizatori', role: 'admin' },
];
