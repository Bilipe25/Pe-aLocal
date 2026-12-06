import { describe, expect, it } from 'vitest';
import {
  allocateOfferDiscount,
  calculateItemOfferDiscount,
  type ItemOfferRule,
} from '@/domain/offers/item-discount';

const rule: ItemOfferRule = {
  maxApplicationsPerOrder: 1,
  productPrice: null,
  quantityPrice: null,
  bogo: null,
};

describe('desconto agregado e rateio de ofertas', () => {
  it('limita aplicações, não unidades de cada linha', () => {
    expect(
      calculateItemOfferDiscount(
        { ...rule, quantityPrice: { requiredQuantity: 3, groupFixedPrice: 4999 } },
        2000,
        7,
      ),
    ).toEqual({ type: 'QUANTITY_PROMOTION', applications: 1, amount: 1001 });
    expect(
      calculateItemOfferDiscount({ ...rule, bogo: { buyQuantity: 2, getQuantity: 1 } }, 2000, 7),
    ).toEqual({ type: 'BOGO', applications: 1, amount: 2000 });
    expect(
      calculateItemOfferDiscount({ ...rule, productPrice: { fixedPrice: 1500 } }, 2000, 7),
    ).toEqual({ type: 'PRODUCT_PROMOTION', applications: 1, amount: 500 });
  });
  it('não concede grupos incompletos', () => {
    expect(
      calculateItemOfferDiscount({ ...rule, bogo: { buyQuantity: 2, getQuantity: 1 } }, 2000, 2)
        .amount,
    ).toBe(0);
    expect(
      calculateItemOfferDiscount(
        { ...rule, quantityPrice: { requiredQuantity: 99, groupFixedPrice: 1000 } },
        2_000_000_000,
        1,
      ).amount,
    ).toBe(0);
  });
  it('distribui cada centavo com desempate estável por ID', () => {
    const lines = [
      { lineId: 'b', quantity: 1 },
      { lineId: 'a', quantity: 1 },
      { lineId: 'c', quantity: 1 },
    ];
    expect(allocateOfferDiscount(1001, lines)).toEqual([
      { lineId: 'a', amount: 334 },
      { lineId: 'b', amount: 334 },
      { lineId: 'c', amount: 333 },
    ]);
    expect(allocateOfferDiscount(1001, [...lines].reverse())).toEqual(
      allocateOfferDiscount(1001, lines),
    );
  });
  it('conserva o desconto em quantidades e valores variados', () => {
    for (let quantity = 1; quantity <= 99; quantity++) {
      for (const amount of [0, 1, 999, 4001, 199999]) {
        const lines = [
          { lineId: 'a', quantity },
          { lineId: 'b', quantity: 99 },
        ];
        const allocations = allocateOfferDiscount(amount, lines);
        expect(allocations.reduce((sum, line) => sum + line.amount, 0)).toBe(amount);
        expect(allocations.every((line) => Number.isInteger(line.amount) && line.amount >= 0)).toBe(
          true,
        );
      }
    }
  });
});
