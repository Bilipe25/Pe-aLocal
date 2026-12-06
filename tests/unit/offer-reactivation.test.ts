import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  transaction: vi.fn(),
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  conflict: vi.fn(),
  audit: vi.fn(),
}));
vi.mock('@/server/database/client', () => ({ getDb: () => ({ $transaction: mocks.transaction }) }));
vi.mock('@/server/services/store-context.service', () => ({
  requireActiveStoreContext: mocks.context,
}));
vi.mock('@/server/repositories/audit-log.repository', () => ({ createAuditLog: mocks.audit }));
vi.mock('@/server/services/offer-conflict.service', () => ({
  assertOfferWindowAvailable: mocks.conflict,
}));

import { setCanonicalOfferActiveForActiveStore } from '@/server/services/offer.service';

const offer = {
  id: '10000000-0000-4000-8000-000000000001',
  kind: 'BOGO',
  name: 'Leve 3',
  version: 4,
  isActive: false,
  modalities: ['PICKUP'],
  startsOn: null,
  endsOnExclusive: null,
  weekdays: [],
  startMinute: null,
  endMinuteExclusive: null,
  bogo: { productId: 'product' },
  productPrice: null,
  quantityPrice: null,
};
const tx = { storeOffer: { findFirst: mocks.findFirst, updateMany: mocks.updateMany } };

describe('reativação canônica', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.context.mockResolvedValue({
      session: { tenantId: 'tenant', userId: 'user' },
      store: { id: 'store', slug: 'store', entitlement: { combosPromotionsEnabled: true } },
    });
    mocks.transaction.mockImplementation(async (fn) => fn(tx));
    mocks.findFirst.mockResolvedValue(offer);
    mocks.updateMany.mockResolvedValue({ count: 1 });
  });
  it('valida o conflito na mesma transação antes de ativar', async () => {
    await setCanonicalOfferActiveForActiveStore(offer.id, 4, true);
    expect(mocks.conflict).toHaveBeenCalledWith(
      tx,
      'tenant',
      'store',
      expect.objectContaining({ productId: 'product', modalities: ['PICKUP'], kind: 'BOGO' }),
      offer.id,
    );
    expect(mocks.conflict.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.updateMany.mock.invocationCallOrder[0],
    );
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: offer.id, tenantId: 'tenant', storeId: 'store', version: 4 },
      data: { isActive: true, version: { increment: 1 } },
    });
  });
  it('não atualiza nem audita uma ativação conflitante', async () => {
    mocks.conflict.mockRejectedValue(new Error('Conflito'));
    await expect(setCanonicalOfferActiveForActiveStore(offer.id, 4, true)).rejects.toThrow(
      'Conflito',
    );
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it('permite pausar sem depender de outra oferta e rejeita versão antiga', async () => {
    await setCanonicalOfferActiveForActiveStore(offer.id, 4, false);
    expect(mocks.conflict).not.toHaveBeenCalled();
    mocks.updateMany.mockClear();
    await expect(setCanonicalOfferActiveForActiveStore(offer.id, 3, true)).rejects.toThrow();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
});
