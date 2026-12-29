import {
  waitFor,
  act,
  cleanup,
  render,
  renderHook,
  screen,
  fireEvent,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MenuBanners, bannerColors } from '@/components/storefront/menu-banners';
import { contrastRatio } from '@/features/customization/domain/contrast';
import { buildMenuBatch } from '@/domain/banners/menu-batch';
import { useLiveCatalog } from '@/hooks/use-live-offers';
import { offerProduct } from '../fixtures/storefront-offers';
const product = { ...offerProduct, tags: [], hasOptions: true, basePrice: 2490 };
const cat = { id: 'c', name: 'Lanches', description: null, image: null, products: [product] };
const offer = {
  kind: 'PRODUCT_PROMOTION' as const,
  id: 'o',
  product,
  regularPrice: 2490,
  offerPrice: 1990,
  version: 1,
  savings: 500,
};
const now = new Date('2026-12-28T23:00:30Z');
const target = {
  kind: 'OFFER',
  id: 'a',
  productId: product.id,
  offerId: 'o',
  badgeText: null,
  currentBase: 2490,
  fixedPrice: 1990,
  endsAt: new Date('2026-12-29T01:00:00Z'),
};
const zone = 'America/Sao_Paulo';
const batch = buildMenuBatch([target], [cat], [offer], zone, now);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it('usa o preço da lista em centavos e o dia da loja', () => {
  expect(batch.cards[0]).toMatchObject({ price: 1990, previous: 2490, label: 'Hoje até as 22h' });
  expect(batch.validForMs).toBe(30000);
});
it('omite preço divergente, produto esgotado e oferta vencida', () => {
  for (const row of [
    { ...target, fixedPrice: 2000 },
    { ...target, currentBase: 1999 },
    { ...target, endsAt: now },
    { ...target, kind: 'COUPON' },
  ])
    expect(buildMenuBatch([row], [cat], [offer], zone, now).cards).toEqual([]);
  expect(
    buildMenuBatch(
      [target],
      [{ ...cat, products: [{ ...product, isSoldOut: true }] }],
      [offer],
      zone,
      now,
    ).cards,
  ).toEqual([]);
});
it('produto acompanha promoção e limita a três posições', () => {
  const rows = ['a', 'b', 'c', 'd'].map((id) => ({
    ...target,
    id,
    kind: 'PRODUCT',
    offerId: null,
  }));
  const b = buildMenuBatch(rows, [cat], [offer], zone, now);
  expect(b.cards.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  expect(b.cards[0]).toMatchObject({ price: 1990, previous: null });
});
const props = {
  color: '#ffffaa',
  showImages: true,
  products: new Map([[product.id, product]]),
  onOpen: vi.fn(),
};
it('não reserva espaço vazio e aviso não tem ação', () => {
  const { container, rerender } = render(<MenuBanners {...props} cards={[]} />);
  expect(container.childElementCount).toBe(0);
  rerender(
    <MenuBanners
      {...props}
      cards={[{ kind: 'NOTICE', title: 'Hoje', subtitle: 'Até as 21h', id: 'b' }]}
    />,
  );
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByText('Hoje')).toBeTruthy();
});
it('sem foto não coloca imagem genérica e o botão abre a oferta', () => {
  render(<MenuBanners {...props} cards={batch.cards} />);
  expect(screen.queryByRole('img')).toBeNull();
  fireEvent.click(screen.getByRole('button'));
  expect(props.onOpen).toHaveBeenCalledWith(batch.cards[0]);
});
it.each(['#ffffff', '#ffffaa', '#000000', '#b73f09', '#00ff00'])(
  'contraste legível %s',
  (color) => {
    const c = bannerColors(color);
    expect(contrastRatio(c.strong, c.ink)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.soft, c.accent)).toBeGreaterThanOrEqual(4.5);
  },
);
it('sincroniza o catálogo só quando muda, inclusive volta de esgotado e pausa', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const initial = { ...batch, catalogRevision: 'r1' };
  const response = (revision: string, available: boolean, changed = true) =>
    Response.json({
      offers: [offer],
      menu: { ...batch, catalogRevision: revision, cards: available ? batch.cards : [] },
      categories: changed
        ? [{ ...cat, products: [{ ...product, isSoldOut: !available }] }]
        : undefined,
    });
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(response('r2', false))
    .mockResolvedValueOnce(response('r3', true))
    .mockResolvedValueOnce(response('r3', true, false))
    .mockResolvedValueOnce(
      Response.json({
        offers: [],
        menu: { ...batch, cards: [], catalogRevision: 'r4' },
        categories: [],
      }),
    );
  vi.stubGlobal('fetch', fetcher);
  const { result } = renderHook(() => useLiveCatalog('loja', [offer], undefined, initial));
  await waitFor(() => expect(result.current.categories?.[0].products[0].isSoldOut).toBe(true));
  expect(result.current.menu?.cards).toEqual([]);
  await act(async () => {
    await result.current.recheck.current();
  });
  expect(result.current.categories?.[0].products[0].isSoldOut).toBe(false);
  expect(result.current.menu?.cards).toHaveLength(1);
  const updated = result.current.categories;
  await act(async () => {
    await result.current.recheck.current();
  });
  expect(result.current.categories).toBe(updated);
  expect(fetcher.mock.calls[2][1].headers['X-Catalog-Revision']).toBe('r3');
  await act(async () => {
    await result.current.recheck.current();
  });
  expect(result.current.categories).toEqual([]);
  expect(result.current.menu?.cards).toEqual([]);
});
it('na mesa atualiza ao vencer usando o intervalo do servidor', async () => {
  vi.useFakeTimers();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const fetcher = vi
    .fn()
    .mockImplementationOnce(async () => Response.json({ offers: [offer], menu: batch }))
    .mockImplementation(async () =>
      Response.json({ offers: [], menu: { cards: [], validForMs: 60000 } }),
    );
  vi.stubGlobal('fetch', fetcher);
  const { result } = renderHook(() => useLiveCatalog('loja', [offer], 'DINE_IN', batch));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(result.current.menu?.cards.length).toBe(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30000);
  });
  expect(result.current.menu?.cards ?? []).toEqual([]);
  expect(fetcher.mock.calls[0][0]).toBe('/api/storefront/loja/offers?mode=table');
  expect(fetcher).toHaveBeenCalledTimes(2);
});
