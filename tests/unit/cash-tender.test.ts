import { describe, expect, it } from 'vitest';

import { cashTenderOptions } from '@/domain/orders/cash-tender';

describe('notas maiores que o total', () => {
  it.each([
    [4_390, [5_000, 10_000]],
    [400, [500, 1_000]],
    // O valor exato é o "Certinho", não uma nota.
    [5_000, [10_000, 20_000]],
    [9_999, [10_000, 20_000]],
    [10_000, [15_000, 20_000]],
    [12_050, [15_000, 20_000]],
    [25_000, [30_000]],
    [31_010, [35_000, 40_000]],
    [0, []],
  ])('%i centavos', (total, options) => {
    expect(cashTenderOptions(total)).toEqual(options);
    expect(options.every((option) => option > total)).toBe(true);
  });
});
