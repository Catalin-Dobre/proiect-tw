import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/AuthProvider.jsx';
import { register } from './api.js';
import Field from './Field.jsx';
import {
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
  fieldErrorsFrom,
  formErrorMessage,
  validateRegister,
} from './validation.js';
import './auth.css';

// Înregistrarea creează mereu un cont de analist (F5.1). După creare, utilizatorul e trimis la
// login, cu emailul completat.
export default function RegisterPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [values, setValues] = useState({ email: '', password: '', confirm: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const change = (event) => setValues({ ...values, [event.target.name]: event.target.value });

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError(null);
    const errors = validateRegister(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const created = await register(values);
      navigate('/login', { replace: true, state: { registered: true, email: created.email } });
    } catch (error) {
      setFieldErrors(fieldErrorsFrom(error));
      setFormError(formErrorMessage(error));
      setSubmitting(false);
    }
  }

  return (
    <section className="auth-page">
      <h1>Cont nou</h1>
      <p className="auth-hint">Contul nou are rolul de analist.</p>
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
          autoComplete="email"
          value={values.email}
          onChange={change}
          error={fieldErrors.email}
          autoFocus
        />
        <Field
          id="password"
          label="Parolă"
          type="password"
          autoComplete="new-password"
          value={values.password}
          onChange={change}
          error={fieldErrors.password}
          hint={`Între ${MIN_PASSWORD_LENGTH} caractere și ${MAX_PASSWORD_BYTES} de octeți (diacriticele ocupă 2).`}
        />
        <Field
          id="confirm"
          label="Confirmă parola"
          type="password"
          autoComplete="new-password"
          value={values.confirm}
          onChange={change}
          error={fieldErrors.confirm}
        />
        <button type="submit" disabled={submitting}>
          {submitting ? 'Se creează contul…' : 'Creează contul'}
        </button>
      </form>

      <p>
        Ai deja cont? <Link to="/login">Autentifică-te</Link>
      </p>
    </section>
  );
}
