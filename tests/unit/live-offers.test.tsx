import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLiveOffers } from '@/hooks/use-live-offers';
import type { PublicStorefrontOfferDto } from '@/types/storefront';
const offer: PublicStorefrontOfferDto = {
  kind: 'AUTOMATIC',
  technicalKind: 'FREE_DELIVERY',
  id: 'one',
  version: 1,
  name: 'Entrega grátis',
  description: null,
  benefitLabel: 'Entrega grátis',
  imageUrl: null,
  imageAssetId: null,
  timeZone: 'America/Fortaleza',
  schedule: {
    startsOn: null,
    endsOnExclusive: null,
    weekdays: [],
    startMinute: 600,
    endMinuteExclusive: 601,
  },
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-10T13:00:30Z'));
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ offers: [] })));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('remove oferta encerrada no minuto correto mesmo sem rede', async () => {
  vi.mocked(fetch).mockRejectedValue(new Error('offline'));
  const { result } = renderHook(() => useLiveOffers('loja', [offer]));
  expect(result.current).toHaveLength(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30021);
  });
  expect(result.current).toHaveLength(0);
});
it('ignora resposta antiga, agrupa retomada e limpa os eventos', async () => {
  let resolveOld!: (value: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
  );
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ offers: [{ ...offer, id: 'new' }] }));
  const { result, unmount } = renderHook(() => useLiveOffers('loja', [offer]));
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(800);
    window.dispatchEvent(new Event('focus'));
  });
  expect(result.current[0].id).toBe('new');
  await act(async () => {
    resolveOld(Response.json({ offers: [offer] }));
  });
  expect(result.current[0].id).toBe('new');
  unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60000);
    window.dispatchEvent(new Event('focus'));
  });
  expect(fetch).toHaveBeenCalledTimes(2);
});
it('não transfere ofertas de uma loja para outra e respeita modalidade', () => {
  const { result, rerender } = renderHook(
    ({ slug }) => useLiveOffers(slug, [{ ...offer, modalities: ['PICKUP'] }], 'DINE_IN'),
    { initialProps: { slug: 'a' } },
  );
  expect(result.current).toEqual([]);
  rerender({ slug: 'b' });
  expect(result.current).toEqual([]);
});
