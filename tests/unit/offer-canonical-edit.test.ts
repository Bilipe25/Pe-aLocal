import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  audit: vi.fn(),
  products: vi.fn(),
  tx: {
    storeAsset: { findFirst: vi.fn() },
    storeOffer: { findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    storeOfferProductPrice: { deleteMany: vi.fn() },
    storeOfferCombo: { deleteMany: vi.fn() },
    storeOfferQuantityPrice: { deleteMany: vi.fn() },
    storeOfferBogo: { deleteMany: vi.fn() },
    storeOfferCartDiscount: { deleteMany: vi.fn() },
    storeOfferFreeDelivery: { deleteMany: vi.fn() },
  },
}));
vi.mock('@/server/database/client', () => ({
  getDb: () => ({ $transaction: (fn: (tx: typeof mocks.tx) => unknown) => fn(mocks.tx) }),
}));
vi.mock('@/server/services/store-context.service', () => ({
  requireActiveStoreContext: mocks.context,
}));
vi.mock('@/server/repositories/audit-log.repository', () => ({ createAuditLog: mocks.audit }));
vi.mock('@/server/repositories/offer.repository', () => ({ findScopedProducts: mocks.products }));
import { updateCanonicalOfferForActiveStore } from '@/server/services/offer.service';
import type { CanonicalOfferAdminInput } from '@/schemas/offers';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const productId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const base = {
  name: 'Oferta revisada',
  description: '',
  productId: undefined,
  fixedPrice: undefined,
  discountValue: undefined,
  minSubtotal: undefined,
  isActive: false,
  modalities: ['PICKUP' as const],
  startsOn: '',
  endsOnExclusive: '',
  weekdays: [],
  startTime: '',
  endTimeExclusive: '',
  maxApplicationsPerOrder: 2,
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({
    session: { tenantId: 'tenant', userId: 'user' },
    store: { id: 'store', slug: 'loja', entitlement: { combosPromotionsEnabled: true } },
  });
  mocks.tx.storeOffer.updateMany.mockResolvedValue({ count: 1 });
  mocks.tx.storeOffer.update.mockResolvedValue({ id, name: base.name, kind: 'BOGO' });
  mocks.products.mockResolvedValue([{ id: productId, basePrice: 2000, archivedAt: null }]);
});
describe('edição canônica', () => {
  it('recusa imagem ausente, removida ou de outra loja antes de gravar', async () => {
    mocks.tx.storeOffer.findFirst.mockResolvedValue({ kind: 'FREE_DELIVERY', version: 3 });
    mocks.tx.storeAsset.findFirst.mockResolvedValue(null);
    await expect(
      updateCanonicalOfferForActiveStore(id, 3, {
        ...base,
        kind: 'FREE_DELIVERY',
        imageAssetId: productId,
      }),
    ).rejects.toThrow();
    expect(mocks.tx.storeAsset.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: productId,
          tenantId: 'tenant',
          storeId: 'store',
          status: 'ACTIVE',
          deletedAt: null,
        }),
      }),
    );
    expect(mocks.tx.storeOffer.updateMany).not.toHaveBeenCalled();
  });
  it.each([
    ['PRODUCT_FIXED_PRICE', { productId, fixedPrice: 15 }, 'storeOfferProductPrice'],
    [
      'QUANTITY_FIXED_PRICE',
      { productId, fixedPrice: 30, requiredQuantity: 2 },
      'storeOfferQuantityPrice',
    ],
    ['BOGO', { productId, buyQuantity: 1, getQuantity: 1 }, 'storeOfferBogo'],
    ['CART_FIXED_DISCOUNT', { discountValue: 5, minSubtotal: 30 }, 'storeOfferCartDiscount'],
    ['FREE_DELIVERY', { minSubtotal: 30 }, 'storeOfferFreeDelivery'],
    [
      'COMBO_FIXED',
      {
        fixedPrice: 30,
        groups: [
          { name: 'A', quantity: 1, choices: [{ productId, priceDelta: 0 }] },
          { name: 'B', quantity: 1, choices: [{ productId, priceDelta: 0 }] },
        ],
      },
      'storeOfferCombo',
    ],
    [
      'COMBO_FLEXIBLE',
      {
        fixedPrice: 30,
        groups: [
          { name: 'A', quantity: 1, choices: [{ productId, priceDelta: 0 }] },
          { name: 'B', quantity: 1, choices: [{ productId, priceDelta: 0 }] },
        ],
      },
      'storeOfferCombo',
    ],
  ])(
    'edita %s com escopo e versão, preservando a identidade da oferta',
    async (kind, fields, table) => {
      mocks.tx.storeOffer.findFirst.mockResolvedValue({ kind, version: 3 });
      await updateCanonicalOfferForActiveStore(id, 3, {
        ...base,
        ...fields,
        kind,
      } as CanonicalOfferAdminInput);
      expect(mocks.tx.storeOffer.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id, tenantId: 'tenant', storeId: 'store', version: 3, archivedAt: null },
          data: expect.objectContaining({ version: { increment: 1 } }),
        }),
      );
      expect(
        mocks.tx[table as Exclude<keyof typeof mocks.tx, 'storeOffer' | 'storeAsset'>].deleteMany,
      ).toHaveBeenCalledWith({ where: { offerId: id, tenantId: 'tenant', storeId: 'store' } });
      expect(mocks.audit).toHaveBeenCalledWith(
        expect.objectContaining({ entityId: id, action: 'PRODUCT_PROMOTION_UPDATED' }),
        mocks.tx,
      );
    },
  );
  it('rejeita troca do tipo antes de qualquer escrita', async () => {
    mocks.tx.storeOffer.findFirst.mockResolvedValue({ kind: 'BOGO', version: 3 });
    await expect(
      updateCanonicalOfferForActiveStore(id, 3, {
        ...base,
        kind: 'FREE_DELIVERY',
      } as CanonicalOfferAdminInput),
    ).rejects.toThrow('tipo');
    expect(mocks.tx.storeOffer.updateMany).not.toHaveBeenCalled();
  });
  it('rejeita versão concorrente e oferta de outro escopo', async () => {
    const input = { ...base, kind: 'FREE_DELIVERY' } as CanonicalOfferAdminInput;
    mocks.tx.storeOffer.findFirst.mockResolvedValue(null);
    await expect(updateCanonicalOfferForActiveStore(id, 3, input)).rejects.toThrow();
    mocks.tx.storeOffer.findFirst.mockResolvedValue({ kind: 'FREE_DELIVERY', version: 4 });
    await expect(updateCanonicalOfferForActiveStore(id, 3, input)).rejects.toThrow();
    expect(mocks.tx.storeOffer.updateMany).not.toHaveBeenCalled();
  });
});
