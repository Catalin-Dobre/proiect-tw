import ReviewPage from './ReviewPage.jsx';

// Coada de revizuire a adminului. Stilurile admin- vin din cadru (app/admin.css).
export default [
  { path: '/admin/review', element: <ReviewPage />, label: 'Revizuire analize', role: 'admin' },
];
