import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  db: {
    posDraft: { findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
    order: { findFirst: vi.fn() },
  },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/database/client', () => ({ getDb: () => mocks.db }));
vi.mock('@/server/services/pos-context.service', () => ({
  requirePosContext: vi.fn(async () => ({
    session: { tenantId: 'tenant-1', userId: 'user-1' },
    store: { id: 'store-1' },
  })),
}));
vi.mock('@/lib/pos-draft/crypto', () => ({
  encryptPosDraftPayload: vi.fn(async () => ({ ciphertext: 'c', iv: 'i' })),
  decryptPosDraftPayload: vi.fn(),
  getPosDraftEncryptionKey: vi.fn(() => 'key'),
  posDraftAad: vi.fn(() => 'aad'),
}));

import { savePosDraft } from '@/server/services/pos-draft.service';

const draftId = '6f0c9a6e-6a43-4f53-9a3f-1e0d0c6b2a11';
const intent = {
  modality: 'PICKUP' as const,
  customerName: '',
  customerPhone: '',
  items: [],
  notes: '',
  paidNow: false,
  saveCustomerData: false,
};

describe('salvar pedido em espera que já virou pedido', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.db.posDraft.findMany.mockResolvedValue([]);
    mocks.db.posDraft.updateMany.mockResolvedValue({ count: 0 });
  });

  it('diz o número do pedido criado em vez de culpar outro terminal', async () => {
    mocks.db.posDraft.findFirst.mockResolvedValue({
      status: 'CONVERTED',
      convertedOrderId: 'order-9',
    });
    mocks.db.order.findFirst.mockResolvedValue({ orderNumber: 87 });

    await expect(savePosDraft({ draftId, expectedVersion: 2, intent } as never)).rejects.toThrow(
      'já foi finalizado como pedido #87',
    );
    expect(mocks.db.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-9', tenantId: 'tenant-1', storeId: 'store-1' },
      }),
    );
  });

  it('mantém o aviso de edição em outro terminal quando não foi convertido', async () => {
    mocks.db.posDraft.findFirst.mockResolvedValue({ status: 'OPEN', convertedOrderId: null });

    await expect(savePosDraft({ draftId, expectedVersion: 2, intent } as never)).rejects.toThrow(
      'alterado em outro terminal',
    );
    expect(mocks.db.order.findFirst).not.toHaveBeenCalled();
  });
});
