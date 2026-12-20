import { describe, expect, it } from 'vitest';

import {
  findOfferConflicts,
  type OfferConflictCandidate,
} from '@/server/services/offer-conflict.service';

function offer(partial: Partial<OfferConflictCandidate> & { id: string }): OfferConflictCandidate {
  return {
    name: partial.id,
    kind: 'CART_FIXED_DISCOUNT',
    productId: null,
    modalities: [],
    startsOn: null,
    endsOnExclusive: null,
    weekdays: [],
    startMinute: null,
    endMinuteExclusive: null,
    ...partial,
  };
}

describe('alerta de ofertas em conflito', () => {
  it('aponta dois descontos de carrinho valendo ao mesmo tempo', () => {
    const conflicts = findOfferConflicts([offer({ id: 'a' }), offer({ id: 'b' })]);
    expect(conflicts).toEqual([
      {
        scope: 'CART',
        offers: [
          { id: 'a', name: 'a', legacy: false },
          { id: 'b', name: 'b', legacy: false },
        ],
      },
    ]);
  });

  it('aponta ofertas diferentes no mesmo produto, inclusive promoção antiga', () => {
    const conflicts = findOfferConflicts([
      offer({ id: 'a', kind: 'BOGO', productId: 'p1' }),
      offer({ id: 'b', kind: 'PRODUCT_FIXED_PRICE', productId: 'p1', legacy: true }),
      offer({ id: 'c', kind: 'BOGO', productId: 'p2' }),
    ]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].scope).toBe('PRODUCT');
    expect(conflicts[0].offers[1].legacy).toBe(true);
  });

  it('não aponta quando agenda ou modalidade não se cruzam', () => {
    expect(
      findOfferConflicts([
        offer({ id: 'a', startsOn: '2026-01-01', endsOnExclusive: '2026-02-01' }),
        offer({ id: 'b', startsOn: '2026-02-01', endsOnExclusive: '2026-03-01' }),
      ]),
    ).toEqual([]);
    expect(
      findOfferConflicts([
        offer({ id: 'a', modalities: ['DELIVERY'] }),
        offer({ id: 'b', modalities: ['PICKUP'] }),
      ]),
    ).toEqual([]);
  });

  it('não mistura carrinho com entrega grátis nem combos', () => {
    expect(
      findOfferConflicts([
        offer({ id: 'a' }),
        offer({ id: 'b', kind: 'FREE_DELIVERY' }),
        offer({ id: 'c', kind: 'COMBO_FIXED' }),
        offer({ id: 'd', kind: 'COMBO_FIXED' }),
      ]),
    ).toEqual([]);
  });
});
