import { describe, expect, it } from 'vitest';

import { estimateCart } from '@/features/storefront/cart-estimate';
import type { CartItem } from '@/stores/cart-store';
import type { CheckoutQuoteAdjustmentDto, CheckoutQuoteDto } from '@/types/storefront';

const soda: CartItem = {
  id: 'soda',
  productId: 'soda',
  productName: 'Refrigerante',
  basePrice: 500,
  quantity: 2,
  notes: '',
  selectedOptions: [],
  unitPrice: 500,
};
const more = { ...soda, quantity: 3 };

function quote(
  items: CartItem[],
  { unitPrice = 500, adjustments = [] as unknown[], discount = 0, deliveryFee = 0 } = {},
) {
  const lines = items.map((item) => ({
    lineId: item.id,
    unitPrice,
    quantity: item.quantity,
    itemTotal: unitPrice * item.quantity,
    options: [],
  }));
  const subtotal = lines.reduce((sum, line) => sum + line.itemTotal, 0);
  return {
    lines,
    adjustments: adjustments as CheckoutQuoteAdjustmentDto[],
    subtotal,
    discount,
    deliveryFee,
    total: subtotal - discount + deliveryFee,
  } as unknown as CheckoutQuoteDto;
}

describe('estimateCart', () => {
  it('usa o preço confirmado pelo servidor ao mudar só a quantidade', () => {
    const result = estimateCart({
      items: [more],
      quote: quote([soda], { unitPrice: 550 }),
      quotedItems: [soda],
      couponCode: null,
    });
    expect(result.lines.get('soda')).toEqual({ unitPrice: 550, total: 1650 });
    expect(result).toMatchObject({ subtotal: 1650, total: 1650 });
  });

  it('usa o preço guardado para item novo ou editado', () => {
    const edited = { ...soda, selectedOptions: [{ id: 'x', name: 'Gelo', price: 100 }] };
    const result = estimateCart({
      items: [
        { ...edited, unitPrice: 600 },
        { ...soda, id: 'new' },
      ],
      quote: quote([soda], { unitPrice: 550 }),
      quotedItems: [soda],
      couponCode: null,
    });
    expect(result.total).toBe(1200 + 1000);
  });

  it('com produto em promoção acerta o total e deixa o subtotal para o servidor', () => {
    const result = estimateCart({
      items: [more],
      quote: quote([soda], {
        discount: 200,
        adjustments: [{ type: 'PRODUCT_PROMOTION', lineId: 'soda', amount: 200 }],
      }),
      quotedItems: [soda],
      couponCode: null,
    });
    expect(result).toMatchObject({ subtotal: null, total: 1200 });
  });

  it.each(['BOGO', 'QUANTITY_PROMOTION'])('não chuta o valor de %s', (type) => {
    const result = estimateCart({
      items: [more],
      quote: quote([soda], {
        discount: 500,
        adjustments: [{ type, lineId: 'soda', amount: 500 }],
      }),
      quotedItems: [soda],
      couponCode: null,
    });
    expect(result.lines.get('soda')?.total).toBeNull();
    expect(result.total).toBeNull();
  });

  it('não chuta o total com cupom ou desconto do pedido todo', () => {
    const base = { items: [more], quotedItems: [soda], couponCode: null };
    expect(
      estimateCart({ ...base, quote: quote([soda]), couponCode: 'BEMVINDO10' }).total,
    ).toBeNull();
    expect(estimateCart({ ...base, quote: quote([soda], { discount: 100 }) }).total).toBeNull();
  });

  it('soma a taxa que o servidor confirmou, e espera quando muda o jeito de receber', () => {
    const base = { items: [more], quotedItems: [soda], couponCode: null };
    const delivery = quote([soda], { deliveryFee: 500 });
    expect(estimateCart({ ...base, quote: delivery })).toMatchObject({
      subtotal: 1500,
      total: 2000,
    });
    expect(estimateCart({ ...base, quote: delivery, sameModality: false })).toMatchObject({
      subtotal: 1500,
      total: null,
    });
    // Trocar só de bairro: mesma conta, taxa nova.
    expect(estimateCart({ ...base, quote: delivery, deliveryFee: 800 }).total).toBe(2300);
    // Frete grátis depende do valor da sacola: não dá para adivinhar.
    expect(
      estimateCart({ ...base, quote: quote([soda], { deliveryFee: 500, discount: 500 }) }).total,
    ).toBeNull();
  });

  it('sem resposta anterior soma os preços guardados', () => {
    expect(
      estimateCart({ items: [soda], quote: null, quotedItems: [], couponCode: null }),
    ).toMatchObject({ subtotal: 1000, total: 1000 });
  });
});
