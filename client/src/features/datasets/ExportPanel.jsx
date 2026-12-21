import { useEffect, useRef, useState } from 'react';
import { downloadExport } from './api.js';
import { CURRENCIES, exportFileName } from './query.js';
import { ErrorMessage } from './Status.jsx';

/**
 * Exportul CSV cu filtrele și sortarea curente. Dacă moneda aleasă diferă de cea a setului,
 * serverul adaugă coloanele convertite; dacă nu are niciun curs, răspunde 502, iar mesajul
 * apare aici, nu ca un fișier stricat.
 */
export default function ExportPanel({ dataset, filters, sort }) {
  const [currency, setCurrency] = useState(dataset.currency);
  const [state, setState] = useState({ status: 'idle', error: null });
  const controller = useRef(null);

  // La părăsirea paginii, o descărcare în curs se anulează.
  useEffect(() => () => controller.current?.abort(), []);

  const download = async () => {
    controller.current?.abort();
    controller.current = new AbortController();
    setState({ status: 'loading', error: null });
    const target = currency === dataset.currency ? undefined : currency;
    try {
      const blob = await downloadExport(
        dataset.id,
        { filters, sort, currency: target },
        controller.current.signal,
      );
      saveBlob(blob, exportFileName(dataset.id, target));
      setState({ status: 'done', error: null });
    } catch (error) {
      if (error.name !== 'AbortError') setState({ status: 'error', error });
    }
  };

  return (
    <div className="ds-export">
      <p>
        Fișierul conține toate rândurile care corespund filtrelor, în ordinea din tabel. Într-o altă
        monedă, sumele originale rămân, iar lângă ele apar sumele convertite și cursul folosit.
      </p>
      <div className="ds-toolbar">
        <label>
          Moneda
          <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code === dataset.currency ? `${code} (moneda setului)` : code}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={download} disabled={state.status === 'loading'}>
          {state.status === 'loading' ? 'Se pregătește fișierul…' : 'Descarcă CSV'}
        </button>
      </div>
      {state.status === 'done' && (
        <p className="ds-status" role="status">
          Fișierul a fost descărcat.
        </p>
      )}
      {state.status === 'error' && <ErrorMessage error={state.error} context="export" />}
    </div>
  );
}

// Salvează fișierul prin browser: un link temporar către Blob, apoi eliberarea memoriei.
function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
