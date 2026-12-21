import { useState } from 'react';
import { ApiError } from '../../api/client.js';
import AggregatePanel from './AggregatePanel.jsx';
import ExportPanel from './ExportPanel.jsx';
import FiltersForm from './FiltersForm.jsx';
import RecordsTable from './RecordsTable.jsx';
import { getDataset } from './api.js';
import { datasetIdFromPath, formatInteger } from './query.js';
import { ErrorMessage, Loading } from './Status.jsx';
import { useRequest } from './useRequest.js';
import './datasets.css';

// Pagina unui set: filtrele se aplică la fel tabelului, agregării și exportului,
// ca fișierul exportat să conțină exact rândurile văzute.
export default function DatasetPage() {
  // Id-ul se citește din adresă, fără react-router, ca zona să nu depindă de cadrul aplicației.
  const id = datasetIdFromPath(window.location.pathname);
  const {
    status,
    data: dataset,
    error,
    reload,
  } = useRequest((signal) => (id ? getDataset(id, signal) : Promise.reject(notFoundError())), [id]);
  const [filters, setFilters] = useState({});
  const [sort, setSort] = useState('-date');

  if (status === 'loading' && !dataset) return <Loading />;
  if (status === 'error') {
    return (
      <section className="ds-page">
        <p>
          <a href="/datasets">← Înapoi la catalog</a>
        </p>
        <ErrorMessage error={error} onRetry={error.status === 404 ? undefined : reload} />
      </section>
    );
  }

  return (
    <section className="ds-page">
      <p>
        <a href="/datasets">← Înapoi la catalog</a>
      </p>
      <h1>{dataset.name}</h1>
      <p className="ds-subtitle">
        {formatInteger(dataset.rowCount)} înregistrări · sume în {dataset.currency}
        {dataset.source ? ` · sursa: ${dataset.source}` : ''}
      </p>
      {dataset.description && <p>{dataset.description}</p>}

      <FiltersForm datasetId={dataset.id} onApply={setFilters} />

      <h2>Înregistrări</h2>
      <RecordsTable
        datasetId={dataset.id}
        currency={dataset.currency}
        filters={filters}
        sort={sort}
        onSortChange={setSort}
      />

      <h2>Agregări</h2>
      <AggregatePanel datasetId={dataset.id} filters={filters} />

      <h2>Export CSV</h2>
      <ExportPanel dataset={dataset} filters={filters} sort={sort} />
    </section>
  );
}

const notFoundError = () =>
  new ApiError({ status: 404, code: 'NOT_FOUND', message: 'Setul de date nu există' });
