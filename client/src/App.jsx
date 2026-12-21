import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './app/AuthProvider.jsx';
import Layout from './app/Layout.jsx';
import RouteGuard from './app/RouteGuard.jsx';
import { featureRoutes } from './app/featureRoutes.js';
import { HomePage, NotFoundPage } from './app/pages.jsx';
import { menuFor } from './app/routing.js';
import './app/app.css';
import './app/admin.css';

// Prima pagină este a cadrului și cere doar autentificare.
const HOME_ROUTE = { path: '/' };

function AppRoutes() {
  const { user } = useAuth();
  const menu = menuFor(featureRoutes, user);

  return (
    <Routes>
      <Route element={<Layout menu={menu} />}>
        <Route
          path="/"
          element={
            <RouteGuard route={HOME_ROUTE}>
              <HomePage menu={menu} />
            </RouteGuard>
          }
        />
        {featureRoutes.map((route) => (
          <Route
            key={route.path}
            path={route.path}
            element={<RouteGuard route={route}>{route.element}</RouteGuard>}
          />
        ))}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
