import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  closeDiningSession,
  getOrCreateDiningSessionForCheckout,
} from '@/server/services/dining-table-session.service';

const mocks = vi.hoisted(() => ({ transaction: vi.fn() }));

vi.mock('@/server/database/client', () => ({ getDb: () => ({ $transaction: mocks.transaction }) }));
vi.mock('@/server/auth', () => ({
  requireTenantStoreAccess: vi.fn().mockResolvedValue({
    session: { tenantId: 'tenant-a', userId: 'user-a' },
    store: { id: 'store-a' },
  }),
}));
vi.mock('@/lib/pusher/server', () => ({
  triggerDiningRoomUpdated: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/server/services/operational-outbox.service', () => ({
  createDiningRoomOperationalEvent: vi.fn().mockResolvedValue({ id: 'event-a' }),
}));

function transactionDouble() {
  return {
    $executeRaw: vi.fn().mockResolvedValue(1),
    diningTableSession: {
      findFirst: vi.fn(),
      create: vi.fn().mockResolvedValue({ id: 'session-new', publicToken: 'S'.repeat(43) }),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    diningTableServiceRequest: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    auditLog: { create: vi.fn().mockResolvedValue({ id: 'audit-a' }) },
  };
}

const table = { id: 'table-08', tenantId: 'tenant-a', storeId: 'store-a' };
const now = new Date('2026-08-20T18:00:00.000Z');

describe('lifecycle transacional da sessão de mesa', () => {
  beforeEach(() => vi.clearAllMocks());

  it('cria a primeira sessão somente dentro do checkout', async () => {
    const tx = transactionDouble();
    tx.diningTableSession.findFirst.mockResolvedValue(null);

    await expect(getOrCreateDiningSessionForCheckout(tx as never, table, now)).resolves.toEqual({
      id: 'session-new',
      publicToken: 'S'.repeat(43),
    });
    expect(tx.$executeRaw).toHaveBeenCalledOnce();
    expect(tx.diningTableSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ diningTableId: 'table-08', openedAt: now }),
      }),
    );
  });

  it('reutiliza a sessão OPEN quando existe pedido ou pagamento pendente', async () => {
    const tx = transactionDouble();
    tx.diningTableSession.findFirst.mockResolvedValue({
      id: 'session-current',
      publicToken: 'C'.repeat(43),
      version: 3,
      openedAt: now,
      orders: [{ id: 'order-a', status: 'PREPARING', paymentStatus: 'PAID', total: 2_000 }],
      serviceRequests: [],
    });

    await expect(getOrCreateDiningSessionForCheckout(tx as never, table, now)).resolves.toEqual({
      id: 'session-current',
      publicToken: 'C'.repeat(43),
    });
    expect(tx.diningTableSession.updateMany).not.toHaveBeenCalled();
    expect(tx.diningTableSession.create).not.toHaveBeenCalled();
  });

  it('fecha e substitui atomicamente uma sessão totalmente resolvida', async () => {
    const tx = transactionDouble();
    tx.diningTableSession.findFirst.mockResolvedValue({
      id: 'session-old',
      publicToken: 'O'.repeat(43),
      version: 8,
      // Mesa parada há mais tempo que o limite de inatividade.
      openedAt: new Date(now.getTime() - 3 * 60 * 60_000),
      orders: [
        {
          id: 'order-a',
          status: 'DELIVERED',
          paymentStatus: 'PAID',
          total: 2_000,
          createdAt: new Date(now.getTime() - 2 * 60 * 60_000),
        },
      ],
      serviceRequests: [],
    });

    await getOrCreateDiningSessionForCheckout(tx as never, table, now);
    expect(tx.diningTableSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'session-old', status: 'OPEN', version: 8 },
      data: { status: 'CLOSED', closedAt: now, version: { increment: 1 } },
    });
    expect(tx.diningTableSession.create).toHaveBeenCalledOnce();
  });

  it('abre outra conta quando o atendimento foi esquecido com pendências', async () => {
    const tx = transactionDouble();
    tx.diningTableSession.findFirst.mockResolvedValue({
      id: 'session-old',
      publicToken: 'O'.repeat(43),
      version: 5,
      openedAt: new Date(now.getTime() - 8 * 60 * 60_000),
      orders: [
        {
          id: 'order-a',
          status: 'READY',
          paymentStatus: 'PENDING',
          total: 2_000,
          createdAt: new Date(now.getTime() - 7 * 60 * 60_000),
        },
      ],
      serviceRequests: [],
    });

    await expect(
      getOrCreateDiningSessionForCheckout(tx as never, table, now),
    ).resolves.toMatchObject({ id: 'session-new' });
    expect(tx.diningTableSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'session-old', status: 'OPEN', version: 5 },
      data: { status: 'CLOSED', closedAt: now, version: { increment: 1 } },
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'DINING_SESSION_CLOSED',
          metadata: expect.objectContaining({
            source: 'AUTO_STALE',
            activeOrderCount: 1,
            paymentsRequiringAction: 1,
          }),
        }),
      }),
    );
  });

  it('mantém a conta quando há chamado recente, mesmo com pedido antigo', async () => {
    const tx = transactionDouble();
    tx.diningTableSession.findFirst.mockResolvedValue({
      id: 'session-current',
      publicToken: 'C'.repeat(43),
      version: 5,
      openedAt: new Date(now.getTime() - 8 * 60 * 60_000),
      orders: [],
      serviceRequests: [{ id: 'request-a', createdAt: new Date(now.getTime() - 60_000) }],
    });

    await expect(
      getOrCreateDiningSessionForCheckout(tx as never, table, now),
    ).resolves.toMatchObject({ id: 'session-current' });
    expect(tx.diningTableSession.create).not.toHaveBeenCalled();
  });
});

describe('fechamento da mesa pela equipe', () => {
  const sessionId = '11111111-1111-4111-8111-111111111111';

  function openSession(hoursIdle: number, order: { status: string; paymentStatus: string }) {
    const tx = transactionDouble();
    const createdAt = new Date(Date.now() - hoursIdle * 60 * 60_000);
    tx.diningTableSession.findFirst.mockResolvedValue({
      id: sessionId,
      status: 'OPEN',
      version: 2,
      diningTableId: 'table-08',
      openedAt: createdAt,
      orders: [{ id: 'order-a', total: 2_000, createdAt, ...order }],
      serviceRequests: [],
      mergedInto: null,
      payments: [],
      splitCount: null,
      guestCount: null,
      splitSettledCents: 0,
      serviceFeeBasisPoints: null,
      serviceFeeWaivedAt: null,
      store: { settings: null },
    });
    mocks.transaction.mockImplementation((operation: (client: unknown) => unknown) =>
      operation(tx),
    );
    return tx;
  }

  it('fecha a mesa com Pix vencido', async () => {
    const tx = openSession(1, { status: 'CANCELLED', paymentStatus: 'FAILED' });
    await expect(closeDiningSession('store-a', { sessionId, expectedVersion: 2 })).resolves.toEqual(
      { changed: true },
    );
    expect(tx.diningTableSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: sessionId, status: 'OPEN', version: 2 } }),
    );
  });

  it('pedido de conta não impede fechar e é resolvido junto; chamado de garçom impede', async () => {
    const tx = openSession(1, { status: 'DELIVERED', paymentStatus: 'PAID' });
    const session = await tx.diningTableSession.findFirst();
    tx.diningTableSession.findFirst.mockResolvedValue({
      ...session,
      serviceRequests: [{ id: 'request-a', type: 'BILL', createdAt: new Date() }],
    });
    await expect(closeDiningSession('store-a', { sessionId, expectedVersion: 2 })).resolves.toEqual(
      { changed: true },
    );
    expect(tx.diningTableServiceRequest.updateMany).toHaveBeenCalledOnce();

    tx.diningTableSession.findFirst.mockResolvedValue({
      ...session,
      serviceRequests: [{ id: 'request-b', type: 'ASSISTANCE', createdAt: new Date() }],
    });
    await expect(
      closeDiningSession('store-a', { sessionId, expectedVersion: 2 }),
    ).rejects.toThrow();
  });

  it('recusa fechar com pendência quando a mesa teve atividade recente, mesmo com motivo', async () => {
    const tx = openSession(1, { status: 'READY', paymentStatus: 'PENDING' });
    await expect(
      closeDiningSession('store-a', { sessionId, expectedVersion: 2, staleReason: 'Esqueceram' }),
    ).rejects.toThrow('atividade recente');
    expect(tx.diningTableSession.updateMany).not.toHaveBeenCalled();
  });

  it('exige motivo e registra as pendências ao encerrar mesa esquecida', async () => {
    const tx = openSession(9, { status: 'READY', paymentStatus: 'PENDING' });
    await expect(closeDiningSession('store-a', { sessionId, expectedVersion: 2 })).rejects.toThrow(
      'em andamento',
    );
    await expect(
      closeDiningSession('store-a', { sessionId, expectedVersion: 2, staleReason: 'Esqueceram' }),
    ).resolves.toEqual({ changed: true });
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: expect.objectContaining({
            source: 'MANUAL_STALE',
            reason: 'Esqueceram',
            paymentsRequiringAction: 1,
          }),
        }),
      }),
    );
  });
});
