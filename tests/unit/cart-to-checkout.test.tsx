import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ push: vi.fn(), pathname: '/loja' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, prefetch: vi.fn() }),
  usePathname: () => mocks.pathname,
}));
vi.mock('next/link', () => ({
  default: ({ prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean | null }) => (
    <a {...props} data-prefetch={String(prefetch)} />
  ),
  useLinkStatus: () => ({ pending: false }),
}));

import { CartCheckoutLink } from '@/components/storefront/cart-checkout-link';
import { StorefrontBottomNav } from '@/components/storefront/storefront-bottom-nav';
import { useCartQuote } from '@/hooks/use-cart-quote';
import { useCheckoutQuote } from '@/hooks/use-checkout-quote';
import {
  readCartQuote,
  readPendingCartQuote,
  rememberCartQuote,
  rememberConfirmedPostalCode,
  resetCartQuoteForTests,
  trackCartQuote,
} from '@/lib/checkout/quote-handoff';
import { markLeavingCart } from '@/lib/navigation/cart-to-checkout';
import type { CheckoutQuoteInput } from '@/schemas/checkout';
import type { CheckoutQuoteDto } from '@/types/storefront';

const line = {
  kind: 'PRODUCT' as const,
  lineId: 'line',
  productId: 'p',
  quantity: 1,
  notes: '',
  optionIds: [],
};
const input: CheckoutQuoteInput = { modality: 'PICKUP', items: [line] };
const quote = (total: number, canCheckout = true) =>
  ({ total, canCheckout, issues: [], lines: [] }) as unknown as CheckoutQuoteDto;
const known = (request: Partial<CheckoutQuoteInput>) => readCartQuote('loja', request);
const pending = (request: Partial<CheckoutQuoteInput>) => readPendingCartQuote('loja', request);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  resetCartQuoteForTests();
  mocks.pathname = '/loja';
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('preparar o finalizar com a sacola aberta', () => {
  const prepare = vi.fn(async () => undefined);
  const link = (props: Partial<ComponentProps<typeof CartCheckoutLink>>) => (
    <CartCheckoutLink
      href="/loja/checkout"
      label="Continuar"
      hint="Retirada"
      amount="R$ 10,00"
      updating={false}
      prepare={prepare}
      {...props}
    />
  );
  const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(2_000)));

  it('traz a página e o código sem esperar o valor', async () => {
    render(link({ updating: true }));
    await flush();
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'true');
    expect(prepare).toHaveBeenCalledOnce();
  });

  it('quem toca antes da confirmação sai na hora, sem ficar preso na sacola', () => {
    render(link({ updating: true }));
    // `true`: ninguém impediu o link de navegar.
    expect(fireEvent.click(screen.getByRole('link'))).toBe(true);
    expect(screen.queryByText('Confirmando os valores…')).toBeNull();
  });

  it('na mesa, mantém o comportamento de antes', async () => {
    const { rerender } = render(link({ prepare: undefined, updating: true }));
    await flush();
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'null');
    expect(fireEvent.click(screen.getByRole('link'))).toBe(false);
    expect(mocks.push).not.toHaveBeenCalled();
    rerender(link({ prepare: undefined }));
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/loja/checkout');
  });
});

describe('total da sacola no finalizar', () => {
  it('aparece na hora e dá lugar à resposta do servidor', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(quote(1200))),
    );
    rememberCartQuote('loja', input, quote(1000));
    const { result } = renderHook(() =>
      useCheckoutQuote({ storeSlug: 'loja', input, readKnownQuote: known }),
    );
    expect(result.current).toMatchObject({ isCurrent: true, quote: { total: 1000 } });
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)));
    expect(fetch).toHaveBeenCalledOnce();
    expect(result.current).toMatchObject({ isCurrent: true, quote: { total: 1200 } });
  });

  it('só vale para o mesmo pedido, na mesma loja, por um minuto e sem pendência', () => {
    rememberCartQuote('loja', { ...input, couponCode: 'oi10' }, quote(1000));
    expect(readCartQuote('loja', { ...input, couponCode: 'OI10' })?.total).toBe(1000);
    expect(readCartQuote('loja', input)).toBeNull();
    expect(readCartQuote('outra', { ...input, couponCode: 'OI10' })).toBeNull();
    expect(
      readCartQuote('loja', { ...input, couponCode: 'OI10', modality: 'DELIVERY' }),
    ).toBeNull();
    expect(
      readCartQuote('loja', {
        ...input,
        couponCode: 'OI10',
        items: [{ ...line, quantity: 2 }],
      }),
    ).toBeNull();
    vi.advanceTimersByTime(60_001);
    expect(readCartQuote('loja', { ...input, couponCode: 'OI10' })).toBeNull();

    rememberCartQuote('loja', input, quote(1000, false));
    expect(readCartQuote('loja', input)).toBeNull();
  });

  it('com CEP, vale só para o CEP que o servidor confirmou naquele bairro', () => {
    const byZone: CheckoutQuoteInput = { ...input, modality: 'DELIVERY', deliveryZoneId: 'centro' };
    rememberCartQuote('loja', byZone, quote(1000));
    expect(readCartQuote('loja', { ...byZone, deliveryPostalCode: '01001000' })).toBeNull();
    rememberConfirmedPostalCode('loja', 'centro', '01001000');
    expect(readCartQuote('loja', { ...byZone, deliveryPostalCode: '01001000' })?.total).toBe(1000);
    expect(readCartQuote('loja', { ...byZone, deliveryPostalCode: '02002000' })).toBeNull();
    rememberConfirmedPostalCode('loja', 'outro', '01001000');
    expect(readCartQuote('loja', { ...byZone, deliveryPostalCode: '01001000' })).toBeNull();
  });

  it('a sacola da loja guarda o total; a da mesa, não', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(quote(1000))),
    );
    const items = [
      {
        id: 'line',
        productId: 'p',
        productName: 'P',
        basePrice: 1000,
        unitPrice: 1000,
        quantity: 1,
        notes: '',
        selectedOptions: [],
      },
    ];
    const cart = (quoteEndpoint?: string) =>
      renderHook(() =>
        useCartQuote({ storeSlug: 'loja', items, revision: 1, modality: 'PICKUP', quoteEndpoint }),
      );
    const table = cart('/api/mesa');
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    expect(readCartQuote('loja', input)).toBeNull();
    table.unmount();
    const store = cart();
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    expect(readCartQuote('loja', input)?.total).toBe(1000);

    // De volta à sacola com o mesmo pedido, o valor já está lá.
    store.unmount();
    expect(cart().result.current).toMatchObject({ status: 'success', quote: { total: 1000 } });
  });

  it('o finalizar aproveita o cálculo que a sacola já esperava, sem pedir outro', async () => {
    let answer!: (response: Response) => void;
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        signal = init.signal ?? undefined;
        return new Promise<Response>((resolve) => (answer = resolve));
      }),
    );
    document.body.innerHTML = '<div class="storefront-theme"></div>';
    const items = [{ id: 'line', productId: 'p', productName: 'P', basePrice: 1000 }].map(
      (item) => ({ ...item, unitPrice: 1000, quantity: 1, notes: '', selectedOptions: [] }),
    );
    const cart = renderHook(() =>
      useCartQuote({ storeSlug: 'loja', items, revision: 1, modality: 'PICKUP' }),
    );
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    markLeavingCart();
    cart.unmount();
    expect(signal?.aborted).toBe(false);

    const { result } = renderHook(() =>
      useCheckoutQuote({
        storeSlug: 'loja',
        input,
        readKnownQuote: known,
        readPendingQuote: pending,
      }),
    );
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
    expect(result.current.isCurrent).toBe(false);
    await act(async () => {
      answer(Response.json(quote(1500)));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current).toMatchObject({ isCurrent: true, quote: { total: 1500 } });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('se o cálculo da sacola falhar, o finalizar pede o seu', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(quote(1500))),
    );
    trackCartQuote('loja', input, Promise.resolve(null));
    const { result } = renderHook(() =>
      useCheckoutQuote({ storeSlug: 'loja', input, readPendingQuote: pending }),
    );
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    expect(fetch).toHaveBeenCalledOnce();
    expect(result.current).toMatchObject({ isCurrent: true, quote: { total: 1500 } });
  });
});

it('o menu traz a tela inteira só do item em que o dedo encostou', () => {
  render(<StorefrontBottomNav storeId="s" storeSlug="loja" />);
  const orders = screen.getByRole('link', { name: 'Pedidos' });
  expect(orders).toHaveAttribute('data-prefetch', 'null');
  fireEvent.pointerDown(orders);
  expect(orders).toHaveAttribute('data-prefetch', 'true');
  expect(screen.getByRole('link', { name: 'Loja' })).toHaveAttribute('data-prefetch', 'null');
});
