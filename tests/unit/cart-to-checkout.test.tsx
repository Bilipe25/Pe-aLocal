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
  rememberCartQuote,
  rememberConfirmedPostalCode,
  resetCartQuoteForTests,
} from '@/lib/checkout/quote-handoff';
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

  it('espera o valor confirmado e então traz a página e o código', async () => {
    const { rerender } = render(link({ updating: true }));
    await flush();
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'null');
    expect(prepare).not.toHaveBeenCalled();

    rerender(link({}));
    await flush();
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'true');
    expect(prepare).toHaveBeenCalledOnce();
  });

  it('quem toca antes da confirmação já adianta a página e segue sozinho', async () => {
    const { rerender } = render(link({ updating: true }));
    fireEvent.click(screen.getByRole('link'));
    await flush();
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'true');
    expect(prepare).toHaveBeenCalledOnce();
    expect(mocks.push).not.toHaveBeenCalled();
    rerender(link({}));
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/loja/checkout');
  });

  it('na mesa, mantém o comportamento de antes', async () => {
    render(link({ prepare: undefined }));
    await flush();
    expect(screen.getByRole('link')).toHaveAttribute('data-prefetch', 'null');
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
    cart();
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    expect(readCartQuote('loja', input)?.total).toBe(1000);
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
