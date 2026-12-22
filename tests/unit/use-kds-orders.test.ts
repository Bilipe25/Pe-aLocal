import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchKdsSnapshot, KDS_READ_TIMEOUT_MS } from '@/hooks/use-kds-orders';
import { isTimeoutError } from '@/lib/with-timeout';

const fetchMock = vi.fn();

/** Rede travada: só termina quando a requisição é abortada. */
function hangingFetch(_url: string, init: RequestInit) {
  return new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
  });
}

describe('leitura da Tela da cozinha', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('desiste e aborta a requisição quando a rede trava', async () => {
    fetchMock.mockImplementation(hangingFetch);
    const outcome = fetchKdsSnapshot('store-a').catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(KDS_READ_TIMEOUT_MS);

    expect(isTimeoutError(await outcome)).toBe(true);
    expect(fetchMock.mock.calls[0]?.[1].signal.aborted).toBe(true);
  });

  it('aborta a leitura quando a consulta é cancelada', async () => {
    fetchMock.mockImplementation(hangingFetch);
    const controller = new AbortController();
    const outcome = fetchKdsSnapshot('store-a', controller.signal).catch((error: unknown) => error);
    controller.abort();
    expect(await outcome).toMatchObject({ name: 'AbortError' });
  });

  it('devolve os dados e propaga a recusa do servidor', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, data: { total: 2 } }));
    await expect(fetchKdsSnapshot('store-a')).resolves.toEqual({ total: 2 });

    fetchMock.mockResolvedValueOnce(
      Response.json({ success: false, error: { code: 'X', message: 'Sem acesso.' } }),
    );
    await expect(fetchKdsSnapshot('store-a')).rejects.toThrow('Sem acesso.');
  });

  it('envia a loja da tela e reconhece a sessão vencida', async () => {
    const login = Response.json({}, { status: 200 });
    Object.defineProperties(login, {
      redirected: { value: true },
      url: { value: 'https://painel.example.com/login?redirect=%2Fdashboard' },
    });
    fetchMock.mockResolvedValueOnce(login);

    await expect(fetchKdsSnapshot('store-a')).rejects.toMatchObject({
      name: 'KdsSyncError',
      code: 'AUTHENTICATION_ERROR',
    });
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body)).toEqual({
      query: 'kdsSnapshot',
      input: { storeId: 'store-a' },
    });
  });
});
