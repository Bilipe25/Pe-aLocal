import { describe, expect, it } from 'vitest';

import { activeReceiptMethods, receiptOptions } from '@/domain/orders/receipt-methods';

const all = {
  acceptsPix: true,
  acceptsCash: true,
  acceptsCardInPerson: true,
  acceptsCardOnDelivery: true,
  pixKeyType: 'EMAIL' as const,
  pixKey: 'loja@exemplo.com',
};

describe('formas ao receber', () => {
  it('cartão da loja vale no balcão e na mesa; o da entrega, só na entrega', () => {
    expect(activeReceiptMethods(all, 'PICKUP')).toEqual(['PIX', 'CARD_IN_PERSON', 'CASH']);
    expect(activeReceiptMethods(all, 'DELIVERY')).toEqual(['PIX', 'CARD_ON_DELIVERY', 'CASH']);
    expect(activeReceiptMethods({ ...all, acceptsCardInPerson: false }, 'DINE_IN')).toEqual([
      'PIX',
      'CASH',
    ]);
  });

  it('Pix sem chave válida não aparece', () => {
    expect(activeReceiptMethods({ ...all, pixKey: 'errada' }, 'PICKUP')).not.toContain('PIX');
    expect(activeReceiptMethods(null, 'PICKUP')).toEqual([]);
  });

  it('a forma combinada continua, mesmo desligada depois, e só há um cartão', () => {
    expect(receiptOptions(['CASH'], 'PIX')).toEqual(['CASH', 'PIX']);
    expect(receiptOptions(['PIX', 'CARD_IN_PERSON'], 'CARD_ON_DELIVERY')).toEqual([
      'PIX',
      'CARD_ON_DELIVERY',
    ]);
    expect(receiptOptions(['PIX', 'CARD_IN_PERSON', 'CASH'], null)).toEqual([
      'CASH',
      'PIX',
      'CARD_IN_PERSON',
    ]);
  });
});
