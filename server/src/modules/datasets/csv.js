// Formatarea CSV pentru export (docs/architecture.md, „export.csv”). Funcții pure, fără I/O.

export const BASE_COLUMNS = Object.freeze([
  'id',
  'date',
  'region',
  'category',
  'product',
  'channel',
  'quantity',
  'unitPrice',
  'total',
  'currency',
]);

export const CONVERSION_COLUMNS = Object.freeze([
  'convertedTotal',
  'convertedCurrency',
  'rate',
  'rateDate',
]);

// Subunități -> text zecimal, doar cu aritmetică pe întregi (fără erori de virgulă mobilă).
export function formatCents(cents) {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(cents);
  const units = Math.trunc(absolute / 100);
  const rest = String(absolute % 100).padStart(2, '0');
  return `${sign}${units}.${rest}`;
}

// Un text care începe cu = + - @ ar fi executat ca formulă de Excel sau LibreOffice (F4.4).
// Se prefixează cu apostrof. Apoi, regula CSV: ghilimele în jurul câmpurilor cu , " sau rând nou.
export function escapeText(value) {
  let text = String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function headerLine(withConversion) {
  const columns = withConversion ? [...BASE_COLUMNS, ...CONVERSION_COLUMNS] : BASE_COLUMNS;
  return `${columns.join(',')}\r\n`;
}

/**
 * @param {object} row rândul din records
 * @param {string} currency moneda setului de date
 * @param {{ currency: string, rate: number, date: string, convert: (cents: number) => number }} [conversion]
 */
export function rowLine(row, currency, conversion) {
  const totalCents = row.quantity * row.unitPriceCents;
  const fields = [
    row.id,
    escapeText(row.date),
    escapeText(row.region),
    escapeText(row.category),
    escapeText(row.product),
    escapeText(row.channel),
    row.quantity,
    formatCents(row.unitPriceCents),
    formatCents(totalCents),
    currency,
  ];
  if (conversion) {
    fields.push(
      formatCents(conversion.convert(totalCents)),
      conversion.currency,
      conversion.rate,
      conversion.date,
    );
  }
  return `${fields.join(',')}\r\n`;
}
