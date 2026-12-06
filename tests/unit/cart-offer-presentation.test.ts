import { describe, expect, it } from 'vitest';
import { presentCartCombo } from '@/features/storefront/cart-offer-presentation';
import type { CartItem } from '@/stores/cart-store';
import type { CheckoutQuoteLineDto, CheckoutQuoteOfferGroupDto } from '@/types/storefront';

const item: CartItem = {
  id: 'cart',
  kind: 'COMBO',
  comboId: 'offer',
  productId: 'offer',
  productName: 'Combo antigo',
  basePrice: 4000,
  quantity: 2,
  unitPrice: 3000,
  notes: '',
  selectedOptions: [],
  comboComponents: [
    {
      comboItemId: 'a',
      groupId: 'g',
      unitIndex: 0,
      productId: 'p',
      productName: 'Burger',
      quantity: 1,
      notes: 'Sem cebola',
      selectedOptions: [{ id: 'o', name: 'Bacon', price: 300 }],
    },
  ],
};
const group: CheckoutQuoteOfferGroupDto = {
  lineId: 'cart',
  comboId: 'offer',
  comboVersion: 2,
  name: 'Combo atual',
  quantity: 2,
  regularBaseAmount: 8000,
  offerBaseAmount: 6500,
  discountAmount: 1500,
  components: [
    { lineId: 'a', comboItemId: 'choice', position: 0 },
    { lineId: 'b', comboItemId: 'choice', position: 1 },
  ],
};
const line: CheckoutQuoteLineDto = {
  lineId: 'a',
  productId: 'p',
  productName: 'Burger',
  imageUrl: null,
  imageAssetId: null,
  quantity: 2,
  unitPrice: 2300,
  itemTotal: 4600,
  notes: 'Sem cebola',
  options: [
    {
      id: 'o',
      name: 'Bacon',
      price: 300,
      position: 0,
      groupId: 'g',
      groupName: 'Extras',
      groupPosition: 0,
    },
  ],
};

describe('combo cotado na sacola', () => {
  it('exibe o total autoritativo com extras e cada observação', () => {
    expect(
      presentCartCombo(item, group, [
        line,
        { ...line, lineId: 'b', unitPrice: 2000, itemTotal: 4000, notes: 'Ao ponto', options: [] },
      ]),
    ).toEqual({
      name: 'Combo atual',
      total: 7100,
      unitPrice: 3550,
      components: [
        { name: '1× Burger — Bacon — Obs.: Sem cebola' },
        { name: '1× Burger — Obs.: Ao ponto' },
      ],
    });
  });
  it('preserva a configuração local enquanto a cotação está incompleta', () => {
    const fallback = presentCartCombo(item, undefined, []);
    expect(fallback).toMatchObject({
      total: 6000,
      unitPrice: 3000,
      components: [{ name: '1× Burger — Bacon — Obs.: Sem cebola' }],
    });
    expect(presentCartCombo(item, group, [line])).toEqual(fallback);
  });
});
