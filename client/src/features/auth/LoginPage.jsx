import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/AuthProvider.jsx';
import { login } from './api.js';
import Field from './Field.jsx';
import {
  fieldErrorsFrom,
  formErrorMessage,
  redirectAfterLogin,
  validateLogin,
} from './validation.js';
import './auth.css';

export default function LoginPage() {
  const { user, signIn } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const target = redirectAfterLogin(location.state?.from);
  const justRegistered = location.state?.registered === true;

  const [values, setValues] = useState({ email: location.state?.email ?? '', password: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Cine e deja autentificat nu are ce căuta pe pagina de login.
  if (user && !submitting) return <Navigate to={target} replace />;

  const change = (event) => setValues({ ...values, [event.target.name]: event.target.value });

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError(null);
    const errors = validateLogin(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const loggedIn = await login(values);
      signIn(loggedIn);
      navigate(target, { replace: true });
    } catch (error) {
      setFieldErrors(fieldErrorsFrom(error));
      setFormError(formErrorMessage(error));
      // După o încercare greșită, parola se scrie din nou.
      setValues((previous) => ({ ...previous, password: '' }));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="auth-page">
      <h1>Autentificare</h1>
      {justRegistered && (
        <p className="auth-success" role="status">
          Contul a fost creat. Autentifică-te cu emailul și parola alese.
        </p>
      )}
      {formError && (
        <p className="auth-form-error" role="alert">
          {formError}
        </p>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <Field
          id="email"
          label="Email"
          type="email"
          autoComplete="username"
          value={values.email}
          onChange={change}
          error={fieldErrors.email}
          autoFocus={!justRegistered}
        />
        <Field
          id="password"
          label="Parolă"
          type="password"
          autoComplete="current-password"
          value={values.password}
          onChange={change}
          error={fieldErrors.password}
          autoFocus={justRegistered}
        />
        <button type="submit" disabled={submitting}>
          {submitting ? 'Se verifică…' : 'Intră în cont'}
        </button>
      </form>

      <p>
        Nu ai cont? <Link to="/register">Creează un cont</Link>
      </p>
    </section>
  );
}
