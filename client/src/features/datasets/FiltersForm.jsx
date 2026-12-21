import { useState } from 'react';
import { aggregate } from './api.js';
import { CHANNELS, CHANNEL_LABELS, EMPTY_FILTERS, cleanFilters, filterErrors } from './query.js';
import { useRequest } from './useRequest.js';

/**
 * Filtrele comune. Se aplică doar la „Aplică”, nu la fiecare tastă, ca serverul să nu
 * primească o cerere pentru fiecare literă.
 * Regiunile și categoriile pentru liste vin din agregarea cu metric=count: așa apar doar
 * valorile care există în set, fără un endpoint nou.
 */
export default function FiltersForm({ datasetId, onApply }) {
  const [values, setValues] = useState(EMPTY_FILTERS);
  const [errors, setErrors] = useState({});
  const regions = useOptions(datasetId, 'region');
  const categories = useOptions(datasetId, 'category');

  const change = (event) => setValues({ ...values, [event.target.name]: event.target.value });

  const submit = (event) => {
    event.preventDefault();
    const filters = cleanFilters(values);
    const found = filterErrors(filters);
    setErrors(found);
    if (Object.keys(found).length === 0) onApply(filters);
  };

  const reset = () => {
    setValues(EMPTY_FILTERS);
    setErrors({});
    onApply({});
  };

  return (
    <form className="ds-filters" onSubmit={submit} aria-label="Filtre">
      <label>
        De la
        <input type="date" name="dateFrom" value={values.dateFrom} onChange={change} />
      </label>
      <label>
        Până la
        <input
          type="date"
          name="dateTo"
          value={values.dateTo}
          onChange={change}
          aria-invalid={Boolean(errors.dateTo)}
          aria-describedby={errors.dateTo ? 'ds-dateTo-error' : undefined}
        />
        {errors.dateTo && (
          <span id="ds-dateTo-error" className="ds-field-error">
            {errors.dateTo}
          </span>
        )}
      </label>
      <label>
        Regiune
        <select name="region" value={values.region} onChange={change}>
          <option value="">Toate</option>
          {regions.map((region) => (
            <option key={region}>{region}</option>
          ))}
        </select>
      </label>
      <label>
        Categorie
        <select name="category" value={values.category} onChange={change}>
          <option value="">Toate</option>
          {categories.map((category) => (
            <option key={category}>{category}</option>
          ))}
        </select>
      </label>
      <label>
        Produs
        <input
          type="text"
          name="product"
          value={values.product}
          onChange={change}
          maxLength={100}
          placeholder="Numele exact"
        />
      </label>
      <label>
        Canal
        <select name="channel" value={values.channel} onChange={change}>
          <option value="">Toate</option>
          {CHANNELS.map((channel) => (
            <option key={channel} value={channel}>
              {CHANNEL_LABELS[channel]}
            </option>
          ))}
        </select>
      </label>
      <div className="ds-actions">
        <button type="submit">Aplică filtrele</button>
        <button type="button" className="ds-secondary" onClick={reset}>
          Resetează
        </button>
      </div>
    </form>
  );
}

// Valorile distincte ale unei coloane. Dacă cererea eșuează, lista rămâne goală:
// filtrul „Toate” funcționează în continuare, iar eroarea se vede în tabel.
function useOptions(datasetId, groupBy) {
  const { data } = useRequest(
    (signal) => aggregate(datasetId, { filters: {}, groupBy, metric: 'count' }, signal),
    [datasetId, groupBy],
  );
  return data ? data.groups.map((group) => group.key) : [];
}
