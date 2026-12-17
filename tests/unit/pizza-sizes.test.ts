import { describe, expect, it } from 'vitest';

import { priceGroupedSelections } from '@/domain/catalog/option-pricing';
import {
  applyPizzaSize,
  applySelectedPizzaSize,
  findSelectedSize,
  flavorPriceForSize,
  sizeFlavorLimitLabel,
} from '@/domain/catalog/pizza-sizes';
import { validateCartItem } from '@/lib/checkout/cart-validator';

const sizes = {
  id: 'sizes',
  kind: 'SIZE' as const,
  pricingMode: 'SUM' as const,
  isMultiple: false,
  minSelections: 1,
  maxSelections: 1,
  options: [
    { id: 'small', price: 0, maxFlavors: 2 },
    { id: 'large', price: 0, maxFlavors: 4 },
  ],
};

const flavors = {
  id: 'flavors',
  kind: 'STANDARD' as const,
  pricingMode: 'AVERAGE' as const,
  isMultiple: true,
  minSelections: 1,
  maxSelections: 4,
  options: [
    {
      id: 'calabresa',
      price: 4000,
      sizePrices: [
        { sizeOptionId: 'small', price: 3000 },
        { sizeOptionId: 'large', price: 6000 },
      ],
    },
    { id: 'margherita', price: 3800, sizePrices: [{ sizeOptionId: 'small', price: 2800 }] },
  ],
};

const border = {
  id: 'border',
  pricingMode: 'SUM' as const,
  isMultiple: false,
  minSelections: 0,
  maxSelections: 1,
  options: [{ id: 'catupiry', price: 800, sizePrices: [{ sizeOptionId: 'small', price: 1 }] }],
};

describe('pizza com tamanho', () => {
  it('encontra o tamanho marcado', () => {
    expect(findSelectedSize([sizes, flavors], ['calabresa', 'large'])?.id).toBe('large');
    expect(findSelectedSize([sizes, flavors], ['calabresa'])).toBeNull();
  });

  it('usa o preço do sabor no tamanho e, sem preço próprio, o preço do sabor', () => {
    expect(flavorPriceForSize(flavors.options[0], 'large')).toBe(6000);
    expect(flavorPriceForSize(flavors.options[1], 'large')).toBe(3800);
    expect(flavorPriceForSize(flavors.options[1], null)).toBe(3800);
  });

  it('ajusta preço e limite só nos grupos de sabores', () => {
    const [sizeGroup, flavorGroup, borderGroup] = applyPizzaSize(
      [sizes, flavors, border],
      sizes.options[0],
    );
    expect(sizeGroup).toBe(sizes);
    expect(borderGroup).toBe(border);
    expect(flavorGroup.maxSelections).toBe(2);
    expect(flavorGroup.options.map((option) => option.price)).toEqual([3000, 2800]);
  });

  it('cobra a média dos sabores no preço do tamanho escolhido', () => {
    const groups = applySelectedPizzaSize([sizes, flavors], ['small', 'calabresa', 'margherita']);
    const selected = new Map([
      ['sizes', [groups[0].options[0]]],
      ['flavors', groups[1].options],
    ]);
    const priced = priceGroupedSelections(groups, selected);
    expect(priced.reduce((total, option) => total + option.price, 0)).toBe(2900);
  });

  it('o servidor recusa mais sabores do que o tamanho aceita', () => {
    const product = {
      id: 'pizza',
      allowNotes: true,
      isAvailable: true,
      isSoldOut: false,
      archivedAt: null,
      optionGroups: [sizes, flavors].map((group) => ({
        ...group,
        title: group.id,
        isRequired: true,
        isActive: true,
        archivedAt: null,
        options: group.options.map((option) => ({
          ...option,
          isAvailable: true,
          archivedAt: null,
        })),
      })),
    };
    const threeFlavors = ['small', 'calabresa', 'margherita', 'extra'];
    product.optionGroups[1].options.push({
      id: 'extra',
      price: 3500,
      isAvailable: true,
      archivedAt: null,
    } as (typeof product.optionGroups)[number]['options'][number]);
    const sized = {
      ...product,
      optionGroups: applySelectedPizzaSize(product.optionGroups, threeFlavors),
    };
    expect(() => validateCartItem(sized, { productId: 'pizza', optionIds: threeFlavors })).toThrow(
      /no máximo 2/,
    );
    const large = ['large', 'calabresa', 'margherita', 'extra'];
    const sizedLarge = {
      ...product,
      optionGroups: applySelectedPizzaSize(product.optionGroups, large),
    };
    expect(() =>
      validateCartItem(sizedLarge, { productId: 'pizza', optionIds: large }),
    ).not.toThrow();
  });

  it('descreve o limite de sabores do tamanho', () => {
    expect(sizeFlavorLimitLabel(1)).toBe('1 sabor');
    expect(sizeFlavorLimitLabel(3)).toBe('Até 3 sabores');
    expect(sizeFlavorLimitLabel(null)).toBeNull();
  });
});
