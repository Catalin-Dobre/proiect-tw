import { useState } from 'react';
import {
  CURRENCIES,
  EMPTY_DATASET_FORM,
  datasetBody,
  datasetFormErrors,
  datasetToForm,
  fieldErrors,
} from './query.js';
import { ErrorMessage } from './Status.jsx';

/**
 * Formular pentru creare (fără `dataset`) sau editare. `onSubmit(body)` face cererea;
 * erorile serverului apar lângă câmpuri (400) sau deasupra butoanelor (409 și restul).
 */
export default function DatasetForm({ dataset, onSubmit, onCancel }) {
  const [values, setValues] = useState(dataset ? datasetToForm(dataset) : EMPTY_DATASET_FORM);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [saving, setSaving] = useState(false);
  const prefix = dataset ? `ds-edit-${dataset.id}` : 'ds-new';

  const change = (event) => setValues({ ...values, [event.target.name]: event.target.value });

  const submit = async (event) => {
    event.preventDefault();
    const found = datasetFormErrors(values);
    setErrors(found);
    setServerError(null);
    if (Object.keys(found).length > 0) return;

    const body = datasetBody(values, dataset);
    if (!body) {
      onCancel?.();
      return;
    }
    setSaving(true);
    try {
      await onSubmit(body);
      if (!dataset) setValues(EMPTY_DATASET_FORM);
    } catch (error) {
      setErrors(fieldErrors(error));
      setServerError(error);
    } finally {
      setSaving(false);
    }
  };

  const field = (name) => ({
    id: `${prefix}-${name}`,
    name,
    value: values[name],
    onChange: change,
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `${prefix}-${name}-error` : undefined,
  });

  const fieldError = (name) =>
    errors[name] && (
      <span id={`${prefix}-${name}-error`} className="ds-field-error">
        {errors[name]}
      </span>
    );

  return (
    <form className="ds-form" onSubmit={submit} noValidate>
      <label htmlFor={`${prefix}-name`}>Nume</label>
      <input type="text" maxLength={200} required {...field('name')} />
      {fieldError('name')}

      <label htmlFor={`${prefix}-description`}>Descriere</label>
      <textarea rows={2} maxLength={2000} {...field('description')} />
      {fieldError('description')}

      <label htmlFor={`${prefix}-source`}>Sursă</label>
      <input type="text" maxLength={200} {...field('source')} />
      {fieldError('source')}

      <label htmlFor={`${prefix}-currency`}>Monedă</label>
      {/* Serverul respinge oricum schimbarea (409); aici doar nu o mai oferim. */}
      <select {...field('currency')} disabled={Boolean(dataset && dataset.rowCount > 0)}>
        {CURRENCIES.map((code) => (
          <option key={code}>{code}</option>
        ))}
      </select>
      {fieldError('currency')}
      {dataset && dataset.rowCount > 0 && (
        <span className="ds-hint">Moneda nu se poate schimba: setul are înregistrări.</span>
      )}

      {serverError && <ErrorMessage error={serverError} context="save" />}

      <div className="ds-actions">
        <button type="submit" disabled={saving}>
          {saving ? 'Se salvează…' : dataset ? 'Salvează' : 'Creează setul'}
        </button>
        {onCancel && (
          <button type="button" className="ds-secondary" onClick={onCancel} disabled={saving}>
            Renunță
          </button>
        )}
      </div>
    </form>
  );
}
