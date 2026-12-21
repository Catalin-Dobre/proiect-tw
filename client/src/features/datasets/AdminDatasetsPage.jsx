import { useState } from 'react';
import DatasetForm from './DatasetForm.jsx';
import { createDataset, deleteDataset, listDatasets, updateDataset } from './api.js';
import { formatInteger } from './query.js';
import { Empty, ErrorMessage, Loading } from './Status.jsx';
import { useRequest } from './useRequest.js';
import './datasets.css';

// Administrarea seturilor de date (doar admin). Drepturile le verifică serverul:
// un analist care ajunge aici primește 403 la orice modificare.
export default function AdminDatasetsPage() {
  const { status, data, error, reload } = useRequest((signal) => listDatasets(signal), []);
  const [editingId, setEditingId] = useState(null);
  const [message, setMessage] = useState('');

  const done = (text) => {
    setMessage(text);
    setEditingId(null);
    reload();
  };

  const create = async (body) => {
    const dataset = await createDataset(body);
    done(`Setul „${dataset.name}” a fost creat.`);
  };

  const update = (id) => async (body) => {
    const dataset = await updateDataset(id, body);
    done(`Setul „${dataset.name}” a fost salvat.`);
  };

  return (
    <section className="ds-page">
      <h1>Administrare seturi de date</h1>
      {message && (
        <p className="ds-status" role="status">
          {message}
        </p>
      )}

      <details className="ds-create">
        <summary>Set nou</summary>
        <p className="ds-hint">
          Un set creat aici este gol. Înregistrările se adaugă prin seed (vezi README).
        </p>
        <DatasetForm onSubmit={create} />
      </details>

      {status === 'loading' && !data && <Loading />}
      {status === 'error' && <ErrorMessage error={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>Nu există încă niciun set de date.</Empty>}
      {data && data.length > 0 && (
        <ul className="ds-cards">
          {data.map((dataset) => (
            <li key={dataset.id} className="ds-card">
              {editingId === dataset.id ? (
                <DatasetForm
                  dataset={dataset}
                  onSubmit={update(dataset.id)}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <>
                  <h2>
                    <a href={`/datasets/${dataset.id}`}>{dataset.name}</a>
                  </h2>
                  <p className="ds-subtitle">
                    {formatInteger(dataset.rowCount)} înregistrări · {dataset.currency}
                    {dataset.source ? ` · ${dataset.source}` : ''}
                  </p>
                  <div className="ds-actions">
                    <button
                      type="button"
                      onClick={() => {
                        setMessage('');
                        setEditingId(dataset.id);
                      }}
                    >
                      Editează
                    </button>
                    <DeleteButton dataset={dataset} onDeleted={done} />
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Ștergerea cere o a doua apăsare, în loc de o fereastră de confirmare a browserului.
function DeleteButton({ dataset, onDeleted }) {
  const [step, setStep] = useState('idle');
  const [error, setError] = useState(null);

  const remove = async () => {
    setStep('deleting');
    setError(null);
    try {
      await deleteDataset(dataset.id);
      onDeleted(`Setul „${dataset.name}” a fost șters.`);
    } catch (failure) {
      setError(failure);
      setStep('idle');
    }
  };

  return (
    <>
      {step === 'idle' && (
        <button type="button" className="ds-danger" onClick={() => setStep('confirm')}>
          Șterge
        </button>
      )}
      {step !== 'idle' && (
        <>
          <button
            type="button"
            className="ds-danger"
            onClick={remove}
            disabled={step === 'deleting'}
          >
            {step === 'deleting'
              ? 'Se șterge…'
              : `Confirmă ștergerea (${formatInteger(dataset.rowCount)} înregistrări)`}
          </button>
          <button
            type="button"
            className="ds-secondary"
            onClick={() => setStep('idle')}
            disabled={step === 'deleting'}
          >
            Renunță
          </button>
        </>
      )}
      {error && <ErrorMessage error={error} context="delete" />}
    </>
  );
}
