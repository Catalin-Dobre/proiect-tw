import AdminDatasetsPage from './AdminDatasetsPage.jsx';
import CatalogPage from './CatalogPage.jsx';
import DatasetPage from './DatasetPage.jsx';

// Paginile zonei de seturi de date. Aplicația le descoperă singură (features/*/routes.jsx).
// `label` apare în meniu; o rută fără `label` nu apare în meniu. `role: 'admin'` ascunde
// pagina celorlalți utilizatori, dar dreptul real îl verifică serverul.
export default [
  { path: '/datasets', element: <CatalogPage />, label: 'Seturi de date' },
  { path: '/datasets/:id', element: <DatasetPage /> },
  {
    path: '/admin/datasets',
    element: <AdminDatasetsPage />,
    label: 'Administrare seturi',
    role: 'admin',
  },
];
