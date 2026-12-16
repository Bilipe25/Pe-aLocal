import { describe, expect, it } from 'vitest';

import {
  allocateOptionGroupCharge,
  minimumFlavorGroupCharge,
  optionGroupCharge,
  priceGroupedSelections,
  priceSelectedOptions,
  selectedOptionIdsCharge,
} from '@/domain/catalog/option-pricing';

describe('preço dos grupos de opções', () => {
  it('soma adicionais, tira a média ou cobra o sabor mais caro', () => {
    expect(optionGroupCharge('SUM', [4290, 4890])).toBe(9180);
    expect(optionGroupCharge('AVERAGE', [4290, 4890])).toBe(4590);
    expect(optionGroupCharge('HIGHEST', [4290, 4890])).toBe(4890);
    expect(optionGroupCharge('AVERAGE', [])).toBe(0);
  });

  it('arredonda a média para o centavo mais próximo', () => {
    expect(optionGroupCharge('AVERAGE', [4990, 5290, 5690])).toBe(5323);
  });

  it('reparte o valor do grupo sem perder centavos', () => {
    const average = allocateOptionGroupCharge('AVERAGE', [4990, 5290, 5690]);
    expect(average.reduce((total, price) => total + price, 0)).toBe(5323);
    expect(average).toEqual([1775, 1774, 1774]);
    expect(allocateOptionGroupCharge('HIGHEST', [4290, 4890])).toEqual([0, 4890]);
    expect(allocateOptionGroupCharge('SUM', [100, 200])).toEqual([100, 200]);
  });

  it('aplica o modo de cada grupo num item com sabores e borda', () => {
    const options = [
      { groupId: 'sabores', price: 4290 },
      { groupId: 'borda', price: 900 },
      { groupId: 'sabores', price: 4890 },
    ];
    const result = priceSelectedOptions(options, (groupId) =>
      groupId === 'sabores' ? 'AVERAGE' : 'SUM',
    );
    expect(result.total).toBe(4590 + 900);
    expect(result.prices).toEqual([2295, 900, 2295]);
  });

  it('calcula o "a partir de" com os sabores mais baratos exigidos', () => {
    expect(
      minimumFlavorGroupCharge({
        pricingMode: 'AVERAGE',
        isRequired: true,
        minSelections: 2,
        prices: [5690, 4990, 5290],
      }),
    ).toBe(5140);
    expect(
      minimumFlavorGroupCharge({
        pricingMode: 'HIGHEST',
        isRequired: true,
        minSelections: 2,
        prices: [5690, 4990, 5290],
      }),
    ).toBe(5290);
    expect(
      minimumFlavorGroupCharge({
        pricingMode: 'SUM',
        isRequired: true,
        minSelections: 1,
        prices: [900],
      }),
    ).toBe(0);
  });

  it('precifica a seleção do formulário e do PDV', () => {
    const groups = [
      {
        id: 'sabores',
        pricingMode: 'HIGHEST' as const,
        options: [
          { id: 'a', price: 4290 },
          { id: 'b', price: 4890 },
        ],
      },
      { id: 'borda', options: [{ id: 'c', price: 900 }] },
    ];
    const selected = new Map([
      ['sabores', groups[0].options.map((option) => ({ ...option, name: option.id }))],
      ['borda', [{ id: 'c', price: 900, name: 'c' }]],
    ]);
    expect(priceGroupedSelections(groups, selected).map((option) => option.price)).toEqual([
      0, 4890, 900,
    ]);
    expect(selectedOptionIdsCharge(groups, ['a', 'b', 'c'])).toBe(5790);
  });
});
