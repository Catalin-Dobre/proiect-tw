import { useEffect, useReducer, useState } from 'react';
import { listRecords } from './api.js';
import {
  CHANNEL_LABELS,
  SORT_OPTIONS,
  currentCursor,
  formatInteger,
  formatMoney,
  initialPager,
  pagerReducer,
} from './query.js';
import { Empty, ErrorMessage, Loading } from './Status.jsx';
import { useRequest } from './useRequest.js';

const PAGE_SIZES = [25, 50, 100];

/**
 * Tabelul de înregistrări, cu paginare pe cursor (GET /api/datasets/:id/records).
 * Când se schimbă filtrele, sortarea sau mărimea paginii, se pornește de la prima pagină:
 * cursorul vechi conține amprenta filtrelor, iar serverul l-ar respinge cu 400.
 */
export default function RecordsTable({ datasetId, currency, filters, sort, onSortChange }) {
  const [limit, setLimit] = useState(50);
  const [pager, dispatch] = useReducer(pagerReducer, initialPager);
  const cursor = currentCursor(pager);

  useEffect(() => dispatch({ type: 'reset' }), [datasetId, filters, sort, limit]);

  const { status, data, error, reload } = useRequest(
    (signal) => listRecords(datasetId, { filters, sort, limit, cursor }, signal),
    [datasetId, filters, sort, limit, cursor],
  );

  // nextCursor din răspuns devine cursorul paginii următoare.
  useEffect(() => {
    if (status === 'ok') dispatch({ type: 'loaded', nextCursor: data.page.nextCursor });
  }, [status, data]);

  const rows = data?.data ?? [];
  const loading = status === 'loading';

  return (
    <div className="ds-records">
      <div className="ds-toolbar">
        <label>
          Sortare
          <select value={sort} onChange={(event) => onSortChange(event.target.value)}>
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Rânduri pe pagină
          <select value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
            {PAGE_SIZES.map((size) => (
              <option key={size}>{size}</option>
            ))}
          </select>
        </label>
      </div>

      {status === 'error' && <ErrorMessage error={error} onRetry={reload} />}
      {loading && !data && <Loading>Se încarcă înregistrările…</Loading>}
      {status === 'ok' && rows.length === 0 && (
        <Empty>Nicio înregistrare nu corespunde filtrelor.</Empty>
      )}

      {rows.length > 0 && status !== 'error' && (
        <div className="ds-table-wrap" aria-busy={loading}>
          <table className="ds-table">
            <caption className="ds-visually-hidden">Înregistrări, pagina {pager.index + 1}</caption>
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Regiune</th>
                <th scope="col">Categorie</th>
                <th scope="col">Produs</th>
                <th scope="col">Canal</th>
                <th scope="col" className="ds-num">
                  Cantitate
                </th>
                <th scope="col" className="ds-num">
                  Preț unitar
                </th>
                <th scope="col" className="ds-num">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.date}</td>
                  <td>{row.region}</td>
                  <td>{row.category}</td>
                  <td>{row.product}</td>
                  <td>{CHANNEL_LABELS[row.channel] ?? row.channel}</td>
                  <td className="ds-num">{formatInteger(row.quantity)}</td>
                  <td className="ds-num">{formatMoney(row.unitPriceCents, currency)}</td>
                  <td className="ds-num">
                    {formatMoney(row.quantity * row.unitPriceCents, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <nav className="ds-pager" aria-label="Paginare">
        <button
          type="button"
          onClick={() => dispatch({ type: 'prev' })}
          disabled={loading || pager.index === 0}
        >
          ← Anterioara
        </button>
        <span>
          Pagina {pager.index + 1}
          {loading && data ? ' · se încarcă…' : ''}
        </span>
        <button
          type="button"
          onClick={() => dispatch({ type: 'next' })}
          disabled={loading || !pager.nextCursor}
        >
          Următoarea →
        </button>
      </nav>
    </div>
  );
}
