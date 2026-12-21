import LoginPage from './LoginPage.jsx';
import RegisterPage from './RegisterPage.jsx';

// Paginile publice: se deschid fără autentificare și apar în meniu doar cât nu ești autentificat.
export default [
  { path: '/login', element: <LoginPage />, label: 'Autentificare', public: true },
  { path: '/register', element: <RegisterPage />, label: 'Cont nou', public: true },
];
