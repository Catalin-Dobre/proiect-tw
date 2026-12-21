import { listDatasets } from './api.js';
import { formatInteger } from './query.js';
import { Empty, ErrorMessage, Loading } from './Status.jsx';
import { useRequest } from './useRequest.js';
import './datasets.css';

// Catalogul: toate seturile de date (GET /api/datasets).
export default function CatalogPage() {
  const { status, data, error, reload } = useRequest((signal) => listDatasets(signal), []);

  return (
    <section className="ds-page">
      <h1>Seturi de date</h1>
      {status === 'loading' && !data && <Loading />}
      {status === 'error' && <ErrorMessage error={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>Nu există încă niciun set de date.</Empty>}
      {data && data.length > 0 && (
        <ul className="ds-cards">
          {data.map((dataset) => (
            <li key={dataset.id} className="ds-card">
              <h2>
                <a href={`/datasets/${dataset.id}`}>{dataset.name}</a>
              </h2>
              {dataset.description && <p>{dataset.description}</p>}
              <dl className="ds-meta">
                <div>
                  <dt>Înregistrări</dt>
                  <dd>{formatInteger(dataset.rowCount)}</dd>
                </div>
                <div>
                  <dt>Monedă</dt>
                  <dd>{dataset.currency}</dd>
                </div>
                {dataset.source && (
                  <div>
                    <dt>Sursă</dt>
                    <dd>{dataset.source}</dd>
                  </div>
                )}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
