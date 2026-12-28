import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  confirm: vi.fn(),
  dispatch: vi.fn(),
  roomUpdated: vi.fn(),
  role: 'OWNER',
}));

vi.mock('@/server/database/client', () => ({ getDb: () => ({ $transaction: mocks.transaction }) }));
vi.mock('@/server/auth', () => ({
  requireTenantStoreAccess: vi.fn(async () => ({
    session: {
      tenantId: 'tenant-a',
      userId: 'user-a',
      name: 'Equipe',
      tenantRole: mocks.role,
      permissionOverrides: {},
    },
    store: { id: 'store-a' },
  })),
}));
vi.mock('@/lib/pusher/server', () => ({
  triggerDiningRoomUpdated: mocks.roomUpdated,
  triggerPaymentUpdated: vi.fn(),
}));
vi.mock('@/server/services/operational-outbox.service', () => ({
  createDiningRoomOperationalEvent: vi.fn().mockResolvedValue({ id: 'event-a' }),
}));
vi.mock('@/server/services/order-event-dispatch.service', () => ({
  dispatchCommittedOrderEvents: mocks.dispatch,
}));
vi.mock('@/server/services/order-payment.service', () => ({
  confirmManualPaymentInTransaction: mocks.confirm,
}));

import { receiveDiningBill } from '@/server/services/dining-bill.service';

const sessionId = '11111111-1111-4111-8111-111111111111';
const first = '22222222-2222-4222-8222-222222222222';
const second = '33333333-3333-4333-8333-333333333333';

function database(status = 'OPEN', payments: Array<{ id: string }> = []) {
  const order = (id: string, total: number) => ({
    id,
    orderNumber: 1,
    status: 'DELIVERED',
    paymentStatus: 'PENDING',
    total,
  });
  const tx = {
    $executeRaw: vi.fn(),
    diningTableSession: {
      findFirst: vi.fn().mockResolvedValue({
        id: sessionId,
        status,
        diningTableId: 'table-a',
        orders: [order(first, 2_000), order(second, 3_500)],
        payments,
      }),
      update: vi.fn().mockResolvedValue({ version: 4 }),
    },
    diningTableServiceRequest: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    auditLog: { create: vi.fn().mockResolvedValue({ id: 'audit-a' }) },
  };
  mocks.transaction.mockImplementation((operation: (client: unknown) => unknown) => operation(tx));
  return tx;
}

describe('receber a conta da mesa', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.role = 'OWNER';
    mocks.roomUpdated.mockResolvedValue(undefined);
    mocks.confirm.mockImplementation(async (_tx, _context, input: { orderId: string }) => ({
      storeId: 'store-a',
      orderId: input.orderId,
      paymentStatus: 'PAID',
      outboxEventIds: [`event-${input.orderId}`],
    }));
  });

  it('recebe parte da conta e mantém o pedido de conta aberto', async () => {
    const tx = database();
    await expect(
      receiveDiningBill('store-a', {
        sessionId,
        method: 'CARD_IN_PERSON',
        orders: [{ orderId: first, expectedVersion: 3 }],
      }),
    ).resolves.toEqual({ receivedCents: 2_000, orderCount: 1, settled: false });
    expect(mocks.confirm).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ canConfirmPayment: true, userId: 'user-a' }),
      { orderId: first, expectedVersion: 3, method: 'CARD_IN_PERSON' },
    );
    expect(tx.diningTableServiceRequest.updateMany).not.toHaveBeenCalled();
    expect(mocks.roomUpdated).not.toHaveBeenCalled();
  });

  it('quita a mesa em uma transação e resolve só o pedido de conta', async () => {
    const tx = database();
    await expect(
      receiveDiningBill('store-a', {
        sessionId,
        method: 'CARD_IN_PERSON',
        orders: [
          { orderId: first, expectedVersion: 3 },
          { orderId: second, expectedVersion: 1 },
        ],
      }),
    ).resolves.toEqual({ receivedCents: 5_500, orderCount: 2, settled: true });
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(tx.diningTableServiceRequest.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { diningTableSessionId: sessionId, status: 'OPEN', type: 'BILL' },
      }),
    );
    expect(mocks.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ eventIds: [`event-${first}`, `event-${second}`] }),
    );
  });

  it('não publica nada quando um dos pedidos falha', async () => {
    database();
    mocks.confirm.mockRejectedValueOnce(new Error('versão antiga'));
    await expect(
      receiveDiningBill('store-a', {
        sessionId,
        method: 'CARD_IN_PERSON',
        orders: [{ orderId: first, expectedVersion: 3 }],
      }),
    ).rejects.toThrow('versão antiga');
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('não mistura com a conta que já está sendo paga por pessoa', async () => {
    database('OPEN', [{ id: 'payment-a' }]);
    await expect(
      receiveDiningBill('store-a', {
        sessionId,
        method: 'CARD_IN_PERSON',
        orders: [{ orderId: first, expectedVersion: 3 }],
      }),
    ).rejects.toThrow('por pessoa');
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it('recusa pedido de outra mesa, pedido repetido e atendimento encerrado', async () => {
    database();
    const foreign = '44444444-4444-4444-8444-444444444444';
    await expect(
      receiveDiningBill('store-a', {
        sessionId,
        method: 'CARD_IN_PERSON',
        orders: [{ orderId: foreign, expectedVersion: 0 }],
      }),
    ).rejects.toThrow('não pertence a esta mesa');
    const repeated = { orderId: first, expectedVersion: 3 };
    await expect(
      receiveDiningBill('store-a', {
        sessionId,
        method: 'CARD_IN_PERSON',
        orders: [repeated, repeated],
      }),
    ).rejects.toThrow();
    database('CLOSED');
    await expect(
      receiveDiningBill('store-a', { sessionId, method: 'CARD_IN_PERSON', orders: [repeated] }),
    ).rejects.toThrow('encerrado');
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it('disputa percebida só no fim da gravação: repete sozinho, sem mostrar erro', async () => {
    const tx = database();
    const conflict = Object.assign(new Error('TransactionWriteConflict'), {
      cause: { originalCode: '40001', kind: 'TransactionWriteConflict' },
    });
    mocks.transaction.mockImplementationOnce(async (operation: (client: unknown) => unknown) => {
      await operation(tx);
      throw conflict;
    });
    await expect(
      receiveDiningBill('store-a', {
        sessionId,
        method: 'PIX',
        orders: [{ orderId: first, expectedVersion: 3 }],
      }),
    ).resolves.toMatchObject({ orderCount: 1, receivedCents: 2_000 });
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(mocks.dispatch).toHaveBeenCalledOnce();
  });
});
