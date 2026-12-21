import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  aggregate,
  createDataset,
  deleteDataset,
  downloadExport,
  exportUrl,
  listRecords,
  updateDataset,
} from './api.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

const stubFetch = (response) => {
  const fetchFn = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('listRecords', () => {
  it('trimite filtrele, sortarea, limita și cursorul și păstrează `page`', async () => {
    const body = { data: [{ id: 1 }], page: { limit: 25, nextCursor: 'abc' } };
    const fetchFn = stubFetch(json(body));

    const result = await listRecords(7, {
      filters: { region: 'Nord', channel: 'online' },
      sort: '-date',
      limit: 25,
      cursor: 'xyz',
    });

    expect(result).toEqual(body);
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/datasets/7/records?region=Nord&channel=online&sort=-date&limit=25&cursor=xyz',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('prima pagină nu trimite cursor', async () => {
    const fetchFn = stubFetch(json({ data: [], page: { limit: 50, nextCursor: null } }));
    await listRecords(7, { filters: {}, sort: '-date', limit: 50, cursor: null });
    expect(fetchFn.mock.calls[0][0]).toBe('/api/datasets/7/records?sort=-date&limit=50');
  });

  it('transformă eroarea serverului în ApiError (cursor invalid -> 400)', async () => {
    stubFetch(
      json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Parametri invalizi',
            details: [{ field: 'cursor', message: 'Cursor invalid' }],
          },
        },
        400,
      ),
    );
    await expect(listRecords(7, { filters: {} })).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      code: 'VALIDATION_ERROR',
      details: [{ field: 'cursor', message: 'Cursor invalid' }],
    });
  });

  it('serverul oprit -> ApiError cu status 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(listRecords(7, { filters: {} })).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('anularea se propagă ca AbortError, nu ca eroare de rețea', async () => {
    const abort = new DOMException('aborted', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));
    await expect(listRecords(7, { filters: {} })).rejects.toBe(abort);
  });
});

describe('aggregate', () => {
  it('cere gruparea și metrica, cu filtrele, și întoarce `data`', async () => {
    const data = { groupBy: 'region', metric: 'count', currency: null, groups: [] };
    const fetchFn = stubFetch(json({ data }));

    await expect(
      aggregate(3, { filters: { dateFrom: '2026-01-01' }, groupBy: 'region', metric: 'count' }),
    ).resolves.toEqual(data);
    expect(fetchFn.mock.calls[0][0]).toBe(
      '/api/datasets/3/aggregate?dateFrom=2026-01-01&groupBy=region&metric=count',
    );
  });
});

describe('administrare', () => {
  it('creare, editare și ștergere folosesc metodele potrivite', async () => {
    const fetchFn = stubFetch(json({ data: { id: 5 } }, 201));
    await createDataset({ name: 'A', currency: 'EUR' });
    expect(fetchFn).toHaveBeenLastCalledWith(
      '/api/datasets',
      expect.objectContaining({ method: 'POST', body: '{"name":"A","currency":"EUR"}' }),
    );

    fetchFn.mockResolvedValue(json({ data: { id: 5 } }));
    await updateDataset(5, { name: 'B' });
    expect(fetchFn).toHaveBeenLastCalledWith(
      '/api/datasets/5',
      expect.objectContaining({ method: 'PATCH', body: '{"name":"B"}' }),
    );

    fetchFn.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(deleteDataset(5)).resolves.toBeNull();
    expect(fetchFn).toHaveBeenLastCalledWith(
      '/api/datasets/5',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('ștergerea blocată de o analiză -> 409', async () => {
    stubFetch(json({ error: { code: 'CONFLICT', message: 'Setul este folosit' } }, 409));
    await expect(deleteDataset(5)).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
  });
});

describe('export', () => {
  it('adresa conține filtrele, sortarea și moneda', () => {
    expect(exportUrl(2, { filters: { channel: 'store' }, sort: 'quantity', currency: 'RON' })).toBe(
      '/api/datasets/2/export.csv?channel=store&sort=quantity&currency=RON',
    );
    expect(exportUrl(2, { filters: {}, sort: '-date' })).toBe(
      '/api/datasets/2/export.csv?sort=-date',
    );
  });

  it('întoarce fișierul ca Blob', async () => {
    stubFetch(new Response('id,date\n1,2026-01-01\n', { status: 200 }));
    const blob = await downloadExport(2, { filters: {}, sort: '-date' });
    expect(await blob.text()).toBe('id,date\n1,2026-01-01\n');
  });

  it('502 de la serviciul de cursuri devine ApiError, nu un fișier', async () => {
    stubFetch(
      json({ error: { code: 'EXTERNAL_SERVICE_ERROR', message: 'Serviciul nu răspunde' } }, 502),
    );
    await expect(
      downloadExport(2, { filters: {}, sort: '-date', currency: 'USD' }),
    ).rejects.toMatchObject({ status: 502, code: 'EXTERNAL_SERVICE_ERROR' });
  });

  it('o eroare fără corp JSON primește cod și mesaj implicite', async () => {
    stubFetch(new Response('Bad Gateway', { status: 502 }));
    await expect(downloadExport(2, { filters: {} })).rejects.toMatchObject({
      status: 502,
      code: 'UNKNOWN_ERROR',
      details: [],
    });
  });
});
