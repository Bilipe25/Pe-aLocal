import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  acceptOrder,
  cancelOrder,
  completeOrder,
  undoLastOrderTransition,
  type OrderMutationContext,
} from '@/server/services/order-workflow.service';

const mocks = vi.hoisted(() => {
  const tx = {
    order: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    payment: {
      updateMany: vi.fn(),
    },
    couponReservation: {
      updateMany: vi.fn(),
    },
    storeOfferUsage: {
      updateMany: vi.fn(),
    },
    couponUsage: {
      findMany: vi.fn(),
      delete: vi.fn(),
    },
    coupon: {
      updateMany: vi.fn(),
    },
    paymentStatusHistory: {
      create: vi.fn(),
    },
    orderStatusHistory: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    orderOutboxEvent: {
      create: vi.fn(),
    },
    storeSettings: { findUnique: vi.fn() },
  };

  return {
    tx,
    transaction: vi.fn(async (callback: (transaction: typeof tx) => unknown) => callback(tx)),
  };
});

vi.mock('@/server/database/client', () => ({
  getDb: () => ({ $transaction: mocks.transaction }),
}));

const context: OrderMutationContext = {
  tenantId: 'tenant-a',
  storeId: 'store-a',
  userId: 'user-a',
  userName: 'Operador',
  canConfirmPayment: true,
  canRefundPayment: true,
};

function orderSnapshot(
  overrides: Partial<{
    status:
      | 'PENDING'
      | 'CONFIRMED'
      | 'PREPARING'
      | 'READY'
      | 'OUT_FOR_DELIVERY'
      | 'DELIVERED'
      | 'CANCELLED';
    paymentStatus: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
    paymentMethod: 'PIX' | 'CASH' | 'CARD_ON_DELIVERY';
    modality: 'PICKUP' | 'DELIVERY';
    version: number;
  }> = {},
) {
  const snapshot = {
    id: 'order-a',
    storeId: 'store-a',
    orderNumber: 12,
    status: 'PENDING' as const,
    paymentStatus: 'PENDING' as const,
    paymentMethod: 'PIX' as const,
    modality: 'PICKUP' as const,
    version: 0,
    total: 2500,
    ...overrides,
  };

  return {
    ...snapshot,
    payment: {
      id: 'payment-a',
      status: snapshot.paymentStatus,
      method: snapshot.paymentMethod,
      amount: 2500,
      provider: null,
    },
    couponReservation: null,
  };
}

describe('OrderWorkflowService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.tx.order.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.payment.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.couponReservation.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.storeOfferUsage.updateMany.mockResolvedValue({ count: 0 });
    mocks.tx.couponUsage.findMany.mockResolvedValue([]);
    mocks.tx.couponUsage.delete.mockResolvedValue({});
    mocks.tx.coupon.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.paymentStatusHistory.create.mockResolvedValue({ id: 'payment-history-a' });
    mocks.tx.orderStatusHistory.create.mockResolvedValue({ id: 'history-new' });
    mocks.tx.auditLog.create.mockResolvedValue({ id: 'audit-new' });
    mocks.tx.orderOutboxEvent.create.mockReset();
    mocks.tx.orderOutboxEvent.create
      .mockResolvedValueOnce({ id: 'outbox-order' })
      .mockResolvedValueOnce({ id: 'outbox-payment' });
  });

  it('aceita pedido com CAS por tenant, loja, status e versão', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(orderSnapshot());

    const result = await acceptOrder(context, { orderId: 'order-a', expectedVersion: 0 });

    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'order-a',
          tenantId: 'tenant-a',
          storeId: 'store-a',
          status: 'PENDING',
          version: 0,
        }),
        data: expect.objectContaining({
          status: 'CONFIRMED',
          version: { increment: 1 },
        }),
      }),
    );
    expect(mocks.tx.orderStatusHistory.create).toHaveBeenCalledOnce();
    expect(mocks.tx.orderStatusHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ versionFrom: 0, versionTo: 1 }),
      }),
    );
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'ORDER_ACCEPTED',
          entity: 'Order',
          entityId: 'order-a',
        }),
      }),
    );
    expect(result).toMatchObject({ status: 'CONFIRMED', version: 1 });
    expect(result.outboxEventIds).toEqual(['outbox-order']);
    expect(mocks.tx.orderOutboxEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'ORDER_ACCEPTED',
          aggregateVersion: 1,
          auditLogId: 'audit-new',
        }),
      }),
    );
  });

  it('não conclui a mutação quando a escrita transacional da outbox falha', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(orderSnapshot());
    mocks.tx.orderOutboxEvent.create.mockReset();
    mocks.tx.orderOutboxEvent.create.mockRejectedValue(new Error('outbox unavailable'));

    await expect(acceptOrder(context, { orderId: 'order-a', expectedVersion: 0 })).rejects.toThrow(
      'outbox unavailable',
    );
    expect(mocks.tx.auditLog.create).toHaveBeenCalledOnce();
  });

  it('gera conflito sem criar histórico quando a versão ficou obsoleta', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(orderSnapshot());
    mocks.tx.order.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      acceptOrder(context, { orderId: 'order-a', expectedVersion: 0 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(mocks.tx.orderStatusHistory.create).not.toHaveBeenCalled();
    expect(mocks.tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('identifica versão obsoleta antes de validar a transição atual', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(orderSnapshot({ status: 'CONFIRMED', version: 1 }));

    await expect(
      acceptOrder(context, { orderId: 'order-a', expectedVersion: 0 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('rejeita transição inválida antes de qualquer escrita', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(orderSnapshot());

    await expect(
      completeOrder(context, { orderId: 'order-a', expectedVersion: 0 }),
    ).rejects.toMatchObject({ code: 'BUSINESS_RULE_ERROR' });
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
    expect(mocks.tx.orderStatusHistory.create).not.toHaveBeenCalled();
  });

  it('exige PIX pago para concluir', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(
      orderSnapshot({ status: 'READY', paymentMethod: 'PIX', paymentStatus: 'PENDING' }),
    );

    await expect(
      completeOrder(context, { orderId: 'order-a', expectedVersion: 0 }),
    ).rejects.toThrow('O pagamento via PIX deve estar confirmado');
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('confirma cash pendente atomicamente durante a conclusão', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(
      orderSnapshot({ status: 'READY', paymentMethod: 'CASH', paymentStatus: 'PENDING' }),
    );

    const result = await completeOrder(context, {
      orderId: 'order-a',
      expectedVersion: 0,
    });

    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'DELIVERED', paymentStatus: 'PAID' }),
      }),
    );
    expect(mocks.tx.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ orderId: 'order-a', status: 'PENDING' }),
        data: expect.objectContaining({ status: 'PAID', confirmedBy: 'user-a' }),
      }),
    );
    expect(result).toMatchObject({
      status: 'DELIVERED',
      paymentStatus: 'PAID',
      paymentUpdated: true,
    });
    expect(mocks.tx.auditLog.create).toHaveBeenCalledTimes(2);
    expect(result.outboxEventIds).toEqual(['outbox-order', 'outbox-payment']);
    expect(mocks.tx.orderOutboxEvent.create).toHaveBeenCalledTimes(2);
    expect(mocks.tx.storeOfferUsage.updateMany).toHaveBeenCalledWith({
      where: { orderId: 'order-a', status: 'RESERVED' },
      data: { status: 'CONSUMED', consumedAt: expect.any(Date), expiresAt: null },
    });
  });

  describe('concluir com outra forma de pagamento', () => {
    beforeEach(() => {
      mocks.tx.storeSettings.findUnique.mockResolvedValue({
        acceptsPix: true,
        acceptsCash: true,
        acceptsCardInPerson: true,
        acceptsCardOnDelivery: true,
        pixKeyType: 'EMAIL',
        pixKey: 'loja@exemplo.com',
      });
    });
    const cash = { status: 'READY', paymentMethod: 'CASH', version: 3 } as const;

    it('combinado em dinheiro e pago no cartão: grava cartão nos dois lugares', async () => {
      mocks.tx.order.findFirst.mockResolvedValue(orderSnapshot(cash));
      const result = await completeOrder(context, {
        orderId: 'order-a',
        expectedVersion: 3,
        method: 'CARD_IN_PERSON',
      });
      expect(result).toMatchObject({ status: 'DELIVERED', paymentStatus: 'PAID', version: 4 });
      expect(mocks.tx.order.updateMany.mock.calls[0]![0].data).toMatchObject({
        paymentMethod: 'CARD_IN_PERSON',
        changeFor: null,
        paymentStatus: 'PAID',
      });
      expect(mocks.tx.payment.updateMany.mock.calls[0]![0]).toMatchObject({
        where: { method: 'CASH' },
        data: { method: 'CARD_IN_PERSON', confirmedBy: 'user-a' },
      });
      expect(mocks.tx.paymentStatusHistory.create.mock.calls[0]![0].data.note).toBe(
        'Combinado: Dinheiro. Recebido: Cartão.',
      );
    });

    it('pago no Pix: confirma o Pix e conclui na mesma transação', async () => {
      mocks.tx.order.findFirst
        .mockResolvedValueOnce(orderSnapshot(cash))
        .mockResolvedValueOnce(orderSnapshot(cash))
        .mockResolvedValueOnce(
          orderSnapshot({
            status: 'READY',
            paymentMethod: 'PIX',
            paymentStatus: 'PAID',
            version: 4,
          }),
        );
      const result = await completeOrder(context, {
        orderId: 'order-a',
        expectedVersion: 3,
        method: 'PIX',
      });
      expect(mocks.transaction).toHaveBeenCalledOnce();
      expect(result).toMatchObject({
        status: 'DELIVERED',
        paymentStatus: 'PAID',
        version: 5,
        paymentUpdated: true,
      });
      expect(mocks.tx.payment.updateMany).toHaveBeenCalledOnce();
      expect(result.outboxEventIds).toHaveLength(2);
    });

    it('sem permissão de receber, não troca nem conclui', async () => {
      mocks.tx.order.findFirst.mockResolvedValue(orderSnapshot(cash));
      await expect(
        completeOrder(
          { ...context, canConfirmPayment: false },
          { orderId: 'order-a', expectedVersion: 3, method: 'CARD_IN_PERSON' },
        ),
      ).rejects.toThrow('permissão');
      expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
    });
  });

  it('não cria histórico quando a atualização financeira concorrente falha', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(
      orderSnapshot({ status: 'READY', paymentMethod: 'CASH', paymentStatus: 'PENDING' }),
    );
    mocks.tx.payment.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      completeOrder(context, { orderId: 'order-a', expectedVersion: 0 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(mocks.tx.orderStatusHistory.create).not.toHaveBeenCalled();
  });

  it('cancela pedido e pagamento pendentes com motivo na mesma transação', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(orderSnapshot());

    const result = await cancelOrder(context, {
      orderId: 'order-a',
      expectedVersion: 0,
      reasonCode: 'CUSTOMER_REQUEST',
      note: 'Cliente desistiu',
    });

    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'CANCELLED',
          paymentStatus: 'CANCELLED',
          cancellationReasonCode: 'CUSTOMER_REQUEST',
          cancelledById: 'user-a',
        }),
      }),
    );
    expect(mocks.tx.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'CANCELLED' }) }),
    );
    expect(mocks.tx.orderStatusHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ reasonCode: 'CUSTOMER_REQUEST' }),
      }),
    );
    expect(result.paymentStatus).toBe('CANCELLED');
    expect(mocks.tx.auditLog.create).toHaveBeenCalledTimes(2);
    expect(result.outboxEventIds).toEqual(['outbox-order', 'outbox-payment']);
    expect(mocks.tx.orderOutboxEvent.create).toHaveBeenCalledTimes(2);
    expect(mocks.tx.storeOfferUsage.updateMany).toHaveBeenCalledWith({
      where: { orderId: 'order-a', status: 'RESERVED' },
      data: { status: 'RELEASED', releasedAt: expect.any(Date) },
    });
  });

  it('bloqueia cancelamento de pedido pago', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(
      orderSnapshot({ paymentStatus: 'PAID', paymentMethod: 'PIX' }),
    );

    await expect(
      cancelOrder(context, {
        orderId: 'order-a',
        expectedVersion: 0,
        reasonCode: 'CUSTOMER_REQUEST',
      }),
    ).rejects.toThrow('precisa ser reembolsado');
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('permite encerrar o pedido depois que o Pix automático foi reembolsado', async () => {
    mocks.tx.order.findFirst.mockResolvedValue({
      ...orderSnapshot({ status: 'CONFIRMED', paymentStatus: 'REFUNDED', version: 3 }),
      payment: { ...orderSnapshot().payment, status: 'REFUNDED', provider: 'MERCADO_PAGO' },
    });

    const result = await cancelOrder(context, {
      orderId: 'order-a',
      expectedVersion: 3,
      reasonCode: 'CUSTOMER_REQUEST',
    });

    expect(result).toMatchObject({ status: 'CANCELLED', version: 4 });
    expect(mocks.tx.payment.updateMany).not.toHaveBeenCalled();
  });

  it('bloqueia cancelamento local enquanto o Pix do provedor ainda pode ser pago', async () => {
    mocks.tx.order.findFirst.mockResolvedValue({
      ...orderSnapshot({ status: 'PENDING', paymentStatus: 'PENDING' }),
      payment: {
        ...orderSnapshot().payment,
        provider: 'MERCADO_PAGO',
      },
    });

    await expect(
      cancelOrder(context, {
        orderId: 'order-a',
        expectedVersion: 0,
        reasonCode: 'CUSTOMER_REQUEST',
      }),
    ).rejects.toThrow('precisa ser cancelado ou expirar no provedor');
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
    expect(mocks.tx.couponReservation.updateMany).not.toHaveBeenCalled();
  });

  it('libera a reserva de cupom somente ao concluir um cancelamento local', async () => {
    mocks.tx.order.findFirst.mockResolvedValue({
      ...orderSnapshot(),
      couponReservation: { id: 'reservation-a', status: 'ACTIVE' },
    });

    await cancelOrder(context, {
      orderId: 'order-a',
      expectedVersion: 0,
      reasonCode: 'CUSTOMER_REQUEST',
    });

    expect(mocks.tx.couponReservation.updateMany).toHaveBeenCalledWith({
      where: { id: 'reservation-a', orderId: 'order-a', status: 'ACTIVE' },
      data: { status: 'RELEASED', releasedAt: expect.any(Date) },
    });
  });

  it('devolve o uso do cupom já contado quando o pedido é cancelado', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(orderSnapshot());
    mocks.tx.couponUsage.findMany.mockResolvedValue([{ id: 'usage-a', couponId: 'coupon-a' }]);

    await cancelOrder(context, {
      orderId: 'order-a',
      expectedVersion: 0,
      reasonCode: 'CUSTOMER_REQUEST',
    });

    expect(mocks.tx.couponUsage.delete).toHaveBeenCalledWith({ where: { id: 'usage-a' } });
    expect(mocks.tx.coupon.updateMany).toHaveBeenCalledWith({
      where: { id: 'coupon-a', usageCount: { gt: 0 } },
      data: { usageCount: { decrement: 1 } },
    });
  });

  it('desfaz somente a última transição reversível do mesmo usuário', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(
      orderSnapshot({ status: 'PREPARING', paymentStatus: 'PAID', version: 2 }),
    );
    mocks.tx.orderStatusHistory.findFirst.mockResolvedValue({
      id: 'history-a',
      fromStatus: 'CONFIRMED',
      toStatus: 'PREPARING',
      changedById: 'user-a',
      source: 'DASHBOARD',
      isUndo: false,
      versionFrom: 1,
      versionTo: 2,
      createdAt: new Date(),
    });

    const result = await undoLastOrderTransition(context, {
      orderId: 'order-a',
      expectedVersion: 2,
    });

    expect(result).toMatchObject({ status: 'CONFIRMED', version: 3 });
    expect(mocks.tx.orderStatusHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ isUndo: true, revertsHistoryId: 'history-a' }),
      }),
    );
    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ preparingAt: null }),
      }),
    );
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'ORDER_TRANSITION_UNDONE' }),
      }),
    );
    expect(result.outboxEventIds).toEqual(['outbox-order']);
  });

  it.each([
    {
      label: 'outro usuário',
      latest: { changedById: 'user-b', source: 'DASHBOARD', isUndo: false, createdAt: new Date() },
    },
    {
      label: 'uma transição que já é undo',
      latest: { changedById: 'user-a', source: 'DASHBOARD', isUndo: true, createdAt: new Date() },
    },
    {
      label: 'uma transição fora da janela',
      latest: {
        changedById: 'user-a',
        source: 'DASHBOARD',
        isUndo: false,
        createdAt: new Date(Date.now() - 3 * 60 * 1000),
      },
    },
  ])('rejeita undo de $label', async ({ latest }) => {
    mocks.tx.order.findFirst.mockResolvedValue(
      orderSnapshot({ status: 'PREPARING', paymentStatus: 'PAID', version: 2 }),
    );
    mocks.tx.orderStatusHistory.findFirst.mockResolvedValue({
      id: 'history-a',
      fromStatus: 'CONFIRMED',
      toStatus: 'PREPARING',
      versionFrom: 1,
      versionTo: 2,
      ...latest,
    });

    await expect(
      undoLastOrderTransition(context, { orderId: 'order-a', expectedVersion: 2 }),
    ).rejects.toMatchObject({ code: 'ORDER_UNDO_NOT_ALLOWED' });
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
    expect(mocks.tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejeita undo quando uma escrita posterior incrementou a versão do pedido', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(
      orderSnapshot({ status: 'PREPARING', paymentStatus: 'PAID', version: 3 }),
    );
    mocks.tx.orderStatusHistory.findFirst.mockResolvedValue({
      id: 'history-a',
      fromStatus: 'CONFIRMED',
      toStatus: 'PREPARING',
      changedById: 'user-a',
      source: 'DASHBOARD',
      isUndo: false,
      versionFrom: 1,
      versionTo: 2,
      createdAt: new Date(),
    });

    await expect(
      undoLastOrderTransition(context, { orderId: 'order-a', expectedVersion: 3 }),
    ).rejects.toMatchObject({ code: 'ORDER_UNDO_NOT_ALLOWED' });
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('propaga falha de auditoria para abortar a transação', async () => {
    mocks.tx.order.findFirst.mockResolvedValue(orderSnapshot());
    mocks.tx.auditLog.create.mockRejectedValue(new Error('audit unavailable'));

    await expect(acceptOrder(context, { orderId: 'order-a', expectedVersion: 0 })).rejects.toThrow(
      'audit unavailable',
    );
  });
});
