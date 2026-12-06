import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertOfferWindowAvailable,
  offerModalitiesOverlap,
} from '@/server/services/offer-conflict.service';

const tx = {
  $queryRaw: vi.fn(),
  storeOffer: { findMany: vi.fn() },
  storeProductPromotion: { findMany: vi.fn() },
};
const scope = {
  kind: 'QUANTITY_FIXED_PRICE' as const,
  productId: 'product',
  modalities: ['PICKUP'],
  startsOn: null,
  endsOnExclusive: null,
  weekdays: [],
  startMinute: null,
  endMinuteExclusive: null,
};
const candidate = { ...scope, id: 'offer', name: 'Oferta', isActive: true, archivedAt: null };

describe('conflitos automáticos por escopo, agenda e modalidade', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tx.$queryRaw.mockResolvedValue([]);
    tx.storeOffer.findMany.mockResolvedValue([]);
    tx.storeProductPromotion.findMany.mockResolvedValue([]);
  });
  it('trata modalidade vazia como todas e aceita modalidades separadas', async () => {
    expect(offerModalitiesOverlap([], ['PICKUP'])).toBe(true);
    expect(offerModalitiesOverlap(['DELIVERY'], ['PICKUP'])).toBe(false);
    tx.storeOffer.findMany.mockResolvedValue([{ ...candidate, modalities: ['DELIVERY'] }]);
    await expect(
      assertOfferWindowAvailable(tx as never, 'tenant', 'store', scope),
    ).resolves.toBeUndefined();
    expect(tx.storeOffer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'tenant', storeId: 'store' }),
      }),
    );
    expect(tx.$queryRaw.mock.calls[0][1]).toBe('store:product');
  });
  it('recusa sobreposição entre tipos diferentes do mesmo produto', async () => {
    tx.storeOffer.findMany.mockResolvedValue([{ ...candidate, kind: 'BOGO' }]);
    await expect(assertOfferWindowAvailable(tx as never, 'tenant', 'store', scope)).rejects.toThrow(
      'sobrepõem',
    );
  });
  it('exclui a própria oferta na reativação mas mantém os demais conflitos', async () => {
    tx.storeOffer.findMany.mockResolvedValue([candidate]);
    await expect(
      assertOfferWindowAvailable(tx as never, 'tenant', 'store', scope, candidate.id),
    ).resolves.toBeUndefined();
    tx.storeOffer.findMany.mockResolvedValue([candidate, { ...candidate, id: 'other' }]);
    await expect(
      assertOfferWindowAvailable(tx as never, 'tenant', 'store', scope, candidate.id),
    ).rejects.toThrow('sobrepõem');
  });
  it.each([{ isActive: false }, { archivedAt: new Date() }, { startsOn: new Date('2030-01-01') }])(
    'ignora canônico inativo ou fora da agenda sem reviver espelho: %j',
    async (state) => {
      tx.storeOffer.findMany.mockResolvedValue([{ ...candidate, ...state }]);
      tx.storeProductPromotion.findMany.mockResolvedValue([{ ...candidate }]);
      await expect(
        assertOfferWindowAvailable(tx as never, 'tenant', 'store', {
          ...scope,
          endsOnExclusive: '2027-01-01',
        }),
      ).resolves.toBeUndefined();
    },
  );
  it('considera promoção legada ainda não migrada', async () => {
    tx.storeProductPromotion.findMany.mockResolvedValue([candidate]);
    await expect(assertOfferWindowAvailable(tx as never, 'tenant', 'store', scope)).rejects.toThrow(
      'sobrepõe',
    );
  });
  it('usa trava de carrinho e não bloqueia combos independentes', async () => {
    await assertOfferWindowAvailable(tx as never, 'tenant', 'store', {
      ...scope,
      kind: 'CART_FIXED_DISCOUNT',
      productId: null,
    });
    expect(tx.$queryRaw.mock.calls[0][1]).toBe('store:CART_FIXED_DISCOUNT');
    expect(tx.storeProductPromotion.findMany).not.toHaveBeenCalled();
    tx.$queryRaw.mockClear();
    await assertOfferWindowAvailable(tx as never, 'tenant', 'store', {
      ...scope,
      kind: 'COMBO_FLEXIBLE',
      productId: null,
    });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
});
