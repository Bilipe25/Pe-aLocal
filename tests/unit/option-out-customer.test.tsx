import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CartView } from '@/components/storefront/cart-view';
import { describeQuoteChanges } from '@/components/storefront/checkout-parts';
import { RepeatOrderNotice } from '@/components/storefront/repeat-order-notice';
import { missingOptionsChoice } from '@/features/storefront/missing-options';
import { STOCK_CHECK_INTERVAL_MS, useStockRefresh } from '@/hooks/use-stock-refresh';
import { useCartStore, type CartItem } from '@/stores/cart-store';
import type { CheckoutQuoteDto, CheckoutQuoteIssueDto } from '@/types/storefront';

const mocks = vi.hoisted(() => ({
  issues: [] as unknown[],
  refresh: vi.fn(),
  router: null as unknown,
}));
mocks.router = { push: vi.fn(), refresh: mocks.refresh };
vi.mock('next/navigation', () => ({ useRouter: () => mocks.router }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), info: vi.fn(), error: vi.fn() }),
}));
vi.mock('@/components/storefront/cart-recommendations', () => ({
  CartRecommendations: () => null,
}));
vi.mock('next/dynamic', () => ({
  default: () =>
    function EditorStub({ item }: { item: CartItem }) {
      return <div role="dialog" aria-label={`Editor de ${item.productName}`} />;
    },
}));
vi.mock('@/hooks/use-cart-quote', () => ({
  useCartQuote: ({ items }: { items: CartItem[] }) => {
    const chosen = new Set(items.flatMap((item) => item.selectedOptions.map(({ id }) => id)));
    const issues = (mocks.issues as CheckoutQuoteIssueDto[]).filter((issue) =>
      issue.missing?.options.some((option) => chosen.has(option.id)),
    );
    return {
      status: 'success',
      error: null,
      retry: vi.fn(),
      quote: {
        canCheckout: issues.length === 0,
        subtotal: 0,
        discount: 0,
        total: 0,
        coupon: null,
        minOrderValue: 0,
        missingForMinimum: 0,
        promisedFulfillmentMinAt: null,
        promisedFulfillmentMaxAt: null,
        issues,
        lines: [],
      },
    };
  },
}));

const burger: CartItem = {
  id: 'line-1',
  productId: 'burger',
  productName: 'X-Burger',
  basePrice: 2_000,
  quantity: 2,
  notes: 'sem cebola',
  selectedOptions: [
    { id: 'bacon', name: 'Bacon', price: 400 },
    { id: 'egg', name: 'Ovo', price: 200 },
  ],
  unitPrice: 2_600,
};
const issue = (missing: Partial<NonNullable<CheckoutQuoteIssueDto['missing']>> = {}) =>
  ({
    code: 'OPTION_UNAVAILABLE',
    message: 'X-Burger: Bacon acabou hoje.',
    lineId: 'line-1',
    missing: {
      options: [{ id: 'bacon', name: 'Bacon' }],
      savingWithout: 400,
      canSwap: true,
      ...missing,
    },
  }) as CheckoutQuoteIssueDto;

function openCart(...issues: CheckoutQuoteIssueDto[]) {
  mocks.issues = issues;
  useCartStore.setState({
    storeId: 'store-1',
    storeSlug: 'loja',
    items: [structuredClone(burger)],
    couponCode: null,
    revision: 1,
    updatedAt: 1,
  });
  render(
    <CartView
      storeId="store-1"
      storeSlug="loja"
      storeName="Burger do Zé"
      acceptingOrders
      unavailableReason=""
    />,
  );
}

describe('adicional que acaba com a sacola aberta', () => {
  it('avisa e só tira quando o cliente escolhe, com o novo preço', async () => {
    openCart(issue());
    expect(await screen.findByText('X-Burger: Bacon acabou hoje.')).toBeVisible();
    // Nada saiu sozinho.
    expect(useCartStore.getState().items[0]).toMatchObject({ unitPrice: 2_600 });
    expect(useCartStore.getState().items[0]!.selectedOptions).toHaveLength(2);

    const button = screen.getByRole('button', { name: /Seguir sem Bacon/ });
    expect(button).toHaveTextContent('44,00');
    fireEvent.click(button);
    expect(useCartStore.getState().items[0]).toMatchObject({
      quantity: 2,
      notes: 'sem cebola',
      unitPrice: 2_200,
      selectedOptions: [{ id: 'egg' }],
    });
    expect(screen.queryByText('X-Burger: Bacon acabou hoje.')).toBeNull();
  });

  it('abre o item para trocar', async () => {
    openCart(issue());
    fireEvent.click(await screen.findByRole('button', { name: /Trocar item/ }));
    expect(screen.getByRole('dialog', { name: 'Editor de X-Burger' })).toBeVisible();
    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it('escolha obrigatória: não oferece seguir sem', async () => {
    openCart(issue({ savingWithout: null }));
    expect(await screen.findByRole('button', { name: /Trocar item/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Seguir sem/ })).toBeNull();
  });

  it('sem nenhuma opção no grupo obrigatório, o cliente não fica preso', async () => {
    openCart(issue({ savingWithout: null, canSwap: false }));
    fireEvent.click(await screen.findByRole('button', { name: /Tirar da sacola/ }));
    expect(screen.queryByRole('button', { name: /Trocar item/ })).toBeNull();
    expect(useCartStore.getState().items).toHaveLength(0);
  });
});

describe('escolha para o item com adicional em falta', () => {
  it('soma mais de um aviso e olha dentro do combo', () => {
    const combo = {
      ...burger,
      selectedOptions: [],
      unitPrice: 5_000,
      comboComponents: [
        { selectedOptions: [burger.selectedOptions[0]!] },
        { selectedOptions: [burger.selectedOptions[1]!] },
      ],
    } as unknown as CartItem;
    const choice = missingOptionsChoice(combo, [
      issue(),
      issue({ options: [{ id: 'egg', name: 'Ovo' }], savingWithout: 200 }),
    ]);
    expect(choice).toMatchObject({ names: ['Bacon', 'Ovo'], itemWithout: { unitPrice: 4_400 } });
    expect(
      choice!.itemWithout!.comboComponents!.every((part) => part.selectedOptions.length === 0),
    ).toBe(true);
  });

  it('ignora o aviso que já foi resolvido', () => {
    expect(missingOptionsChoice({ ...burger, selectedOptions: [] }, [issue()])).toBeNull();
  });
});

it('no envio, o checkout diz qual adicional acabou', () => {
  const quote = { lines: [], issues: [], total: 0 } as unknown as CheckoutQuoteDto;
  expect(describeQuoteChanges(quote, { ...quote, issues: [issue()] }).join(' ')).toContain(
    'Bacon acabou hoje',
  );
});

it('"Pedir de novo" avisa o que voltou sem o adicional', async () => {
  sessionStorage.setItem(
    'pedidolocal:repeat-notice:store-1',
    JSON.stringify({
      issues: [],
      priceChanges: [],
      withoutOptions: [{ productName: 'X-Burger', options: ['Bacon'] }],
      createdAt: Date.now(),
    }),
  );
  render(<RepeatOrderNotice storeId="store-1" />);
  expect(await screen.findByRole('status')).toHaveTextContent('X-Burger: voltou sem Bacon');
});

describe('cardápio aberto', () => {
  const reply = (stamp: string) => async () => Response.json({ stamp });
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.refresh.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it('só atualiza quando algo mudou, em até 20 segundos', async () => {
    const request = vi.fn(reply('a'));
    vi.stubGlobal('fetch', request);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    renderHook(() => useStockRefresh({ storeSlug: 'loja', stamp: 'a' }));
    await wait(1_500 + STOCK_CHECK_INTERVAL_MS);
    expect(request).toHaveBeenCalledWith('/api/storefront/loja/stock', expect.anything());
    expect(mocks.refresh).not.toHaveBeenCalled();
    request.mockImplementation(reply('b'));
    await wait(STOCK_CHECK_INTERVAL_MS);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it('não consulta com a aba escondida e confere ao voltar', async () => {
    const request = vi.fn(reply('a'));
    vi.stubGlobal('fetch', request);
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    renderHook(() => useStockRefresh({ storeSlug: 'loja', stamp: 'a' }));
    await wait(STOCK_CHECK_INTERVAL_MS * 3);
    expect(request).not.toHaveBeenCalled();
    visible.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(0);
    expect(request).toHaveBeenCalledTimes(1);
  });
});
