import { describe, expect, it } from 'vitest';

import { describeQuoteChanges } from '@/components/storefront/checkout-parts';
import type { CheckoutQuoteDto } from '@/types/storefront';

const quote: CheckoutQuoteDto = {
  quoteFingerprint: 'a'.repeat(64),
  storeId: 'store-1',
  storeSlug: 'loja-1',
  lines: [
    {
      lineId: 'item-1',
      productId: 'd665460d-b4be-48e6-8cb2-33ab2e5cc8a1',
      productName: 'Produto',
      imageUrl: null,
      imageAssetId: null,
      quantity: 1,
      notes: '',
      options: [],
      unitPrice: 2_000,
      itemTotal: 2_000,
    },
  ],
  subtotal: 2_000,
  discount: 0,
  deliveryFee: 500,
  total: 2_500,
  minOrderValue: 0,
  missingForMinimum: 0,
  deliveryZoneId: '4da03571-bffd-45ef-8c44-20686c487838',
  deliveryZoneName: 'Centro',
  estimatedMinMinutes: 30,
  estimatedMaxMinutes: 50,
  promisedFulfillmentMinAt: '2026-07-27T22:30:00.000Z',
  promisedFulfillmentMaxAt: '2026-07-27T22:50:00.000Z',
  coupon: null,
  issues: [],
  canCheckout: true,
};

describe('mudanças da cotação', () => {
  it('explica todas as mudanças relevantes da cotação', () => {
    const removedLine = {
      ...quote.lines[0],
      lineId: 'removed-line',
      productId: 'removed-product',
      productName: 'Suco',
      quantity: 1,
      unitPrice: 800,
      itemTotal: 800,
    };
    const addedLine = {
      ...quote.lines[0],
      lineId: 'added-line',
      productId: 'added-product',
      productName: 'Batata',
      quantity: 1,
      unitPrice: 1_200,
      itemTotal: 1_200,
    };
    const previous = {
      ...quote,
      lines: [...quote.lines, removedLine],
      subtotal: 2_800,
      total: 3_300,
      coupon: { code: 'ANTIGO10', discount: 200 },
      discount: 200,
      issues: [
        {
          code: 'MIN_ORDER_NOT_REACHED' as const,
          message: 'Faltavam itens para o pedido mínimo.',
        },
      ],
      canCheckout: false,
    };
    const next = {
      ...quote,
      quoteFingerprint: 'b'.repeat(64),
      lines: [
        {
          ...quote.lines[0],
          productName: 'Produto artesanal',
          quantity: 2,
          options: [
            {
              id: 'option-1',
              name: 'Bacon',
              price: 300,
              position: 0,
              groupId: 'group-1',
              groupName: 'Adicionais',
              groupPosition: 0,
            },
          ],
          unitPrice: 2_300,
          itemTotal: 4_600,
          notes: 'Sem cebola',
        },
        addedLine,
      ],
      subtotal: 5_800,
      discount: 580,
      deliveryFee: 700,
      total: 5_920,
      deliveryZoneId: 'new-zone',
      deliveryZoneName: 'Zona Sul',
      estimatedMinMinutes: 45,
      estimatedMaxMinutes: 65,
      coupon: { code: 'NOVO10', discount: 580 },
      issues: [
        {
          code: 'PRODUCT_UNAVAILABLE' as const,
          message: 'Um adicional ficou indisponível.',
          lineId: 'item-1',
        },
      ],
      canCheckout: false,
    };

    const changes = describeQuoteChanges(previous, next);

    expect(changes).toEqual(
      expect.arrayContaining([
        'Item removido: 1× Suco.',
        'Item adicionado: 1× Batata por R$ 12,00.',
        'Nome do item: “Produto” agora é “Produto artesanal”.',
        'Quantidade de Produto artesanal: 1 → 2.',
        'Adicionais de Produto artesanal: sem adicionais → Bacon (R$ 3,00).',
        'Preço unitário de Produto artesanal: R$ 20,00 → R$ 23,00.',
        'Total de Produto artesanal: R$ 20,00 → R$ 46,00.',
        'A observação de Produto artesanal foi atualizada.',
        'Região de entrega atualizada para Zona Sul.',
        'Prazo estimado atualizado para 45–65 min.',
        'Cupom alterado de ANTIGO10 para NOVO10.',
        'Resolvido: Faltavam itens para o pedido mínimo.',
        'Atenção: Um adicional ficou indisponível.',
      ]),
    );
  });

  it('nunca apresenta uma lista vazia quando apenas o fingerprint mudou', () => {
    expect(
      describeQuoteChanges(quote, {
        ...quote,
        quoteFingerprint: 'c'.repeat(64),
      }),
    ).toEqual([
      'Os valores do pedido foram atualizados. Confira os itens, condições e valores abaixo.',
    ]);
  });
});
