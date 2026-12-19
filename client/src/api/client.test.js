import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, getHealth } from './client.js';

const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api', () => {
  it('întoarce conținutul din { data } și cere /api cu cookie-uri', async () => {
    const fetchFn = vi.fn().mockResolvedValue(reply({ data: { status: 'ok', database: 'ok' } }));
    vi.stubGlobal('fetch', fetchFn);

    await expect(getHealth()).resolves.toEqual({ status: 'ok', database: 'ok' });

    expect(fetchFn).toHaveBeenCalledWith(
      '/api/health',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );
  });

  it('trimite corpul ca JSON, cu antetul potrivit', async () => {
    const fetchFn = vi.fn().mockResolvedValue(reply({ data: { id: 1 } }, 201));
    vi.stubGlobal('fetch', fetchFn);

    await api('/analyses', { method: 'POST', body: { name: 'Raport' } });

    const [, options] = fetchFn.mock.calls[0];
    expect(options.body).toBe('{"name":"Raport"}');
    expect(options.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('204 întoarce null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));

    await expect(api('/analyses/1', { method: 'DELETE' })).resolves.toBeNull();
  });

  it('transformă eroarea serverului în ApiError, cu cod și detalii', async () => {
    const body = {
      error: { code: 'VALIDATION_ERROR', message: 'Date invalide', details: [{ field: 'name', message: 'Lipsește' }] },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(body, 400)));

    const error = await api('/analyses', { method: 'POST', body: {} }).catch((e) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Date invalide',
      details: [{ field: 'name', message: 'Lipsește' }],
    });
  });

  it('un răspuns de eroare fără formatul comun primește un cod generic', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 502 })));

    const error = await api('/health').catch((e) => e);

    expect(error).toMatchObject({ status: 502, code: 'UNKNOWN_ERROR', details: [] });
  });

  it('când serverul nu răspunde, aruncă NETWORK_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(api('/health')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('anularea cererii nu este tratată ca eroare de rețea', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));

    await expect(api('/health')).rejects.toMatchObject({ name: 'AbortError' });
  });
});
