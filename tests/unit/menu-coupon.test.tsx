import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LiveCoupon } from '@/components/storefront/menu-coupon';
import { couponCard, couponLabel } from '@/domain/banners/menu-batch';
import { useCartStore } from '@/stores/cart-store';
import { toast } from 'sonner';
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
const card = couponCard(
  'a',
  { code: 'BEM10', type: 'PERCENTAGE', value: 10, minOrderValue: 3000, maxDiscount: 500 },
  'Cupom até domingo',
);
const colors = { accent: '#000', soft: '#fff', strong: '#023', ink: '#fff' };
const batch = { cards: [card], validForMs: 1000 };
const cart = useCartStore.getState;
const verify = vi.fn(async () => batch);
function show(tableCart?: string) {
  render(
    <LiveCoupon
      card={card}
      colors={colors}
      context={{ verify, scope: 'shop', storeSlug: 'loja', tableCart }}
    />,
  );
}
function click(text = 'Usar') {
  fireEvent.click(screen.getByRole('button', { name: text }));
}
beforeEach(() => {
  cart().setStore('shop', 'loja');
  cart().clearCart();
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('guarda um cupom na sacola vazia e mostra o mínimo sem reservar desconto', async () => {
  show();
  click();
  await screen.findByText('Na sacola');
  expect(cart().couponCode).toBe('BEM10');
  expect(screen.getByText(/Faltam.*30,00/)).toBeVisible();
  expect(verify).toHaveBeenCalledTimes(1);
});
it('pede consentimento e não substitui se o cliente cancelar', async () => {
  cart().setCouponCode('ANTERIOR');
  show();
  click();
  click('Manter atual');
  expect(cart().couponCode).toBe('ANTERIOR');
  expect(verify).not.toHaveBeenCalled();
  click();
  click('Trocar');
  await screen.findByText('Na sacola');
  expect(cart().couponCode).toBe('BEM10');
});
it('mantém o anterior quando o cupom some antes da confirmação', async () => {
  cart().setCouponCode('ANTERIOR');
  show();
  click();
  verify.mockResolvedValueOnce({ ...batch, cards: [] });
  click('Trocar');
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(cart().couponCode).toBe('ANTERIOR');
});
it('não grava em outra loja durante a revalidação', async () => {
  show();
  click();
  act(() => cart().setStore('other', 'outra'));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(cart().couponCode).toBeNull();
});
it('sem rede não altera a sacola', async () => {
  verify.mockRejectedValueOnce(new Error());
  show();
  click();
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(cart().couponCode).toBeNull();
});
it.each([undefined, '/q/abc/cart'])('mostra valor da cotação da sacola %s', async (table) => {
  const fetcher = vi.fn(async () =>
    Response.json({
      issues: [{ code: 'COUPON_INVALID', couponMissing: 1010, message: 'mínimo' }],
      lines: [],
    }),
  );
  vi.stubGlobal('fetch', fetcher);
  cart().addItem({
    productId: 'prod',
    productName: 'Lanche',
    basePrice: 2490,
    unitPrice: 2490,
    quantity: 1,
    notes: '',
    selectedOptions: [],
  });
  show(table);
  click();
  await screen.findByText(/Faltam.*10,10/);
  expect(fetcher).toHaveBeenCalledWith(
    table
      ? '/api/storefront/q/abc/checkout/quote'
      : '/api/storefront/loja/checkout/quote?context=cart',
    expect.objectContaining({ body: expect.stringContaining('BEM10') }),
  );
});
it('formata teto, valor fixo e última data no fuso da loja', () => {
  expect(card.title).toMatch(/10%.*5,00/);
  expect(
    couponCard(
      'b',
      { code: 'FIXO', type: 'FIXED', value: 750, minOrderValue: null, maxDiscount: null },
      'Cupom',
    ).title,
  ).toMatch(/7,50/);
  expect(
    couponLabel(new Date('2027-01-04T03:00Z'), 'America/Sao_Paulo', new Date('2027-01-03T21:00Z')),
  ).toBe('Cupom até hoje');
});
