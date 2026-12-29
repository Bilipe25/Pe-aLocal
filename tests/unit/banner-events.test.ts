import { afterEach, it, expect, vi } from 'vitest';
import { recordBannerTap, reportBannerOrder } from '@/components/storefront/banner-events';
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});
it('não envia em prévia sem métricas e tolera falha de rede', async () => {
  const send = vi.fn().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', send);
  recordBannerTap('loja', 'scope', { id: 'a' }, false);
  expect(send).not.toHaveBeenCalled();
  expect(recordBannerTap('loja', 'scope', { id: 'a', metricsTag: 'tag' }, false)).toBeUndefined();
  reportBannerOrder('loja', 'scope', 'token');
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(send).toHaveBeenCalledTimes(1);
});
it('usa apenas recibos da sacola atual, uma vez, mesmo com toque em andamento', async () => {
  const send = vi
    .fn()
    .mockResolvedValue({ ok: true, status: 200, json: async () => ({ receipt: 'abc' }) });
  vi.stubGlobal('fetch', send);
  recordBannerTap('loja', 'mesa1', { id: 'a', metricsTag: 'tag' }, true);
  reportBannerOrder('loja', 'mesa2', 'outro');
  reportBannerOrder('loja', 'mesa1', 'token');
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(JSON.parse(send.mock.calls[1][1].body)).toEqual({
    type: 'order',
    token: 'token',
    receipts: ['abc'],
  });
  reportBannerOrder('loja', 'mesa1', 'depois');
  expect(send).toHaveBeenCalledTimes(2);
});
