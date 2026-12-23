import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/database/client', () => ({
  getDb: () => ({ coupon: { findMany: mocks.findMany } }),
}));

import { announcedCouponCodes, getPublicStoreCoupons } from '@/server/queries/public-coupons';

const now = new Date('2026-12-23T15:00:00-03:00');
const store = {
  id: 'loja-1',
  tenantId: 'tenant-1',
  timeZone: 'America/Sao_Paulo',
  banners: [{ href: '/loja?coupon=VOLTA10' }],
};
const coupon = (overrides: Record<string, unknown> = {}) => ({
  code: 'VOLTA10',
  type: 'PERCENTAGE',
  value: 10,
  minOrderValue: null,
  maxDiscount: null,
  maxUsages: null,
  usageCount: 0,
  isActive: true,
  startsAt: null,
  // Vence na virada do ano: o último dia de uso é 31/12.
  expiresAt: new Date('2027-01-01T00:00:00-03:00'),
  _count: { reservations: 0 },
  ...overrides,
});

describe('cupons da aba Loja', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lê só os códigos divulgados em banner', () => {
    expect(
      announcedCouponCodes([
        { href: '/loja?coupon=VOLTA10' },
        { href: '/loja?coupon=VOLTA10' },
        { href: '#category-1' },
        { href: 'https://outro.site/?coupon=FORA' },
        { href: null },
      ]),
    ).toEqual(['VOLTA10']);
  });

  it('sem banner de cupom não consulta o banco nem revela códigos', async () => {
    expect(await getPublicStoreCoupons({ ...store, banners: [{ href: null }] }, now)).toEqual([]);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it('busca na própria loja e descreve o desconto', async () => {
    mocks.findMany.mockResolvedValue([
      coupon(),
      coupon({ code: 'DEZ', type: 'FIXED', value: 1_000, minOrderValue: 5_000, expiresAt: null }),
    ]);

    const [percentage, fixed] = await getPublicStoreCoupons(store, now);

    expect(mocks.findMany.mock.calls[0][0].where).toEqual({
      tenantId: 'tenant-1',
      storeId: 'loja-1',
      code: { in: ['VOLTA10'] },
      isActive: true,
    });
    expect(percentage).toEqual({
      code: 'VOLTA10',
      title: '10% de desconto',
      detail: 'Cupom válido até 31/12',
    });
    expect(fixed.title).toMatch(/^R\$\s10,00 de desconto$/);
    expect(fixed.detail).toMatch(/^Cupom DEZ · a partir de R\$\s50,00$/);
  });

  it('esconde o que o checkout recusaria', async () => {
    mocks.findMany.mockResolvedValue([
      coupon({ expiresAt: new Date('2026-12-23T14:59:00-03:00') }),
      coupon({ startsAt: new Date('2026-12-24T00:00:00-03:00') }),
      coupon({ maxUsages: 5, usageCount: 4, _count: { reservations: 1 } }),
    ]);
    expect(await getPublicStoreCoupons(store, now)).toEqual([]);
  });

  it('avisa quando é o último dia', async () => {
    mocks.findMany.mockResolvedValue([
      coupon({ expiresAt: new Date('2026-12-24T00:00:00-03:00') }),
    ]);
    expect((await getPublicStoreCoupons(store, now))[0].detail).toBe('Cupom válido só hoje');
  });
});
