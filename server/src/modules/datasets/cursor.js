import { createHash } from 'node:crypto';
import { AppError } from '../../utils/AppError.js';

// Cursorul pentru paginarea keyset: ultima valoare a coloanei de sortare, ultimul id,
// sortarea și o amprentă a filtrelor. E JSON codat base64url, deci clientul îl tratează ca
// text opac. Nu e secret: dacă cineva îl modifică, cel mult cere altă pagină din același set,
// pe care oricum o poate vedea.

const invalid = (message) =>
  new AppError('VALIDATION_ERROR', 'Parametri invalizi', [{ field: 'cursor', message }]);

// Amprenta filtrelor: aceleași filtre dau aceeași amprentă, indiferent de ordinea parametrilor.
export function fingerprint(filters) {
  const canonical = JSON.stringify(
    Object.keys(filters)
      .sort()
      .map((key) => [key, filters[key]]),
  );
  return createHash('sha256').update(canonical).digest('base64url').slice(0, 16);
}

export function encodeCursor({ sort, value, id, filters }) {
  const payload = { s: sort, v: value, i: id, f: fingerprint(filters) };
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

// Verifică și decodează cursorul. Orice nepotrivire înseamnă 400, nu o pagină greșită.
export function decodeCursor(cursor, { sort, filters }) {
  let payload;
  try {
    payload = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalid('Cursor invalid');
  }
  if (payload === null || typeof payload !== 'object') throw invalid('Cursor invalid');

  const { s, v, i, f } = payload;
  if (s !== sort) throw invalid('Cursorul a fost creat pentru altă sortare');
  if (f !== fingerprint(filters)) throw invalid('Cursorul a fost creat pentru alte filtre');
  if (!Number.isSafeInteger(i) || i < 1) throw invalid('Cursor invalid');

  const column = sort.replace(/^-/, '');
  const validValue =
    column === 'date'
      ? typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
      : Number.isSafeInteger(v);
  if (!validValue) throw invalid('Cursor invalid');

  return { value: v, id: i };
}
