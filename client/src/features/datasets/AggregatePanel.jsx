import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { aggregate } from './api.js';
import { GROUP_BY_OPTIONS, METRIC_OPTIONS, formatMetric, groupLabel } from './query.js';
import { Empty, ErrorMessage, Loading } from './Status.jsx';
import { useRequest } from './useRequest.js';

/**
 * Agregarea calculată pe server (GET /api/datasets/:id/aggregate), cu aceleași filtre ca
 * tabelul. Rezultatul apare ca grafic și ca tabel; tabelul arată valorile exacte.
 * Lunile au grafic linie (evoluție în timp), restul grafic cu bare (comparație între grupuri).
 */
export default function AggregatePanel({ datasetId, filters }) {
  const [groupBy, setGroupBy] = useState('month');
  const [metric, setMetric] = useState('revenue');

  const { status, data, error, reload } = useRequest(
    (signal) => aggregate(datasetId, { filters, groupBy, metric }, signal),
    [datasetId, filters, groupBy, metric],
  );

  return (
    <div className="ds-aggregate">
      <div className="ds-toolbar">
        <label>
          Grupare
          <select value={groupBy} onChange={(event) => setGroupBy(event.target.value)}>
            {GROUP_BY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Indicator
          <select value={metric} onChange={(event) => setMetric(event.target.value)}>
            {METRIC_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {status === 'error' && <ErrorMessage error={error} onRetry={reload} />}
      {status === 'loading' && !data && <Loading>Se calculează…</Loading>}
      {data && status !== 'error' && (
        <AggregateResult result={data} loading={status === 'loading'} />
      )}
    </div>
  );
}

function AggregateResult({ result, loading }) {
  const { groupBy, metric, currency, groups } = result;
  // Rezultatul afișat este cel primit, nu cel ales acum în liste: cât se încarcă o cerere
  // nouă, etichetele rămân în acord cu valorile.
  const format = (value) => formatMetric(value, metric, currency);
  // Sumele vin în subunități; axa le arată în unități (lei, euro), ca tabelul.
  const tick = (value) => compact(currency ? value / 100 : value);
  const metricLabel = METRIC_OPTIONS.find((option) => option.value === metric)?.label ?? metric;

  if (groups.length === 0) return <Empty>Nicio înregistrare nu corespunde filtrelor.</Empty>;

  const rows = groups.map((group) => ({
    label: groupLabel(group.key, groupBy),
    value: group.value,
  }));

  return (
    <div aria-busy={loading} className={loading ? 'ds-stale' : undefined}>
      {groupBy === 'none' ? (
        <p className="ds-total">
          {metricLabel}: <strong>{format(groups[0].value)}</strong>
        </p>
      ) : (
        <div className="ds-chart" role="img" aria-label={`Grafic: ${metricLabel} pe grupuri`}>
          <ResponsiveContainer width="100%" height={300}>
            {groupBy === 'month' ? (
              <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 8, left: 16 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="label" />
                <YAxis tickFormatter={tick} width={64} />
                <Tooltip formatter={(value) => [format(value), metricLabel]} />
                <Line type="monotone" dataKey="value" stroke="#2563eb" strokeWidth={2} />
              </LineChart>
            ) : (
              <BarChart data={rows} margin={{ top: 8, right: 16, bottom: 8, left: 16 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="label" />
                <YAxis tickFormatter={tick} width={64} />
                <Tooltip formatter={(value) => [format(value), metricLabel]} />
                <Bar dataKey="value" fill="#2563eb" />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}

      <div className="ds-table-wrap">
        <table className="ds-table">
          <thead>
            <tr>
              <th scope="col">Grup</th>
              <th scope="col" className="ds-num">
                {metricLabel}
                {currency ? ` (${currency})` : ''}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td className="ds-num">{format(row.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Axa Y arată valori scurte (12,3 mil.); valoarea exactă e în tabel și în tooltip.
const compactFormat = new Intl.NumberFormat('ro-RO', { notation: 'compact' });
const compact = (value) => compactFormat.format(value);
