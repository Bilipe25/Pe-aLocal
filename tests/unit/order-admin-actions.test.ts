import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  acceptOrderAction,
  addInternalOrderNoteAction,
  cancelOrderAction,
  completeOrderAction,
  confirmPaymentAction,
  markPaymentFailedAction,
  refundPaymentAction,
  retryFailedPaymentAction,
} from '@/features/orders/admin-actions';
import { Permission } from '@/server/permissions';

const mocks = vi.hoisted(() => ({
  requireActiveStoreContext: vi.fn(),
  acceptOrder: vi.fn(),
  completeOrder: vi.fn(),
  cancelOrder: vi.fn(),
  confirmManualPayment: vi.fn(),
  markPaymentFailed: vi.fn(),
  retryFailedPayment: vi.fn(),
  refundPayment: vi.fn(),
  triggerOrderUpdated: vi.fn(),
  triggerPaymentUpdated: vi.fn(),
  dispatchCommittedOrderEvents: vi.fn(),
  addOrderInternalNote: vi.fn(),
}));

vi.mock('@/server/database/client', () => ({ getDb: vi.fn() }));
vi.mock('@/server/services/store-context.service', () => ({
  requireActiveStoreContext: mocks.requireActiveStoreContext,
}));
vi.mock('@/server/services/order-workflow.service', () => ({
  acceptOrder: mocks.acceptOrder,
  startOrderPreparation: vi.fn(),
  markOrderReady: vi.fn(),
  dispatchOrder: vi.fn(),
  completeOrder: mocks.completeOrder,
  cancelOrder: mocks.cancelOrder,
  undoLastOrderTransition: vi.fn(),
}));
vi.mock('@/server/services/order-payment.service', () => ({
  confirmManualPayment: mocks.confirmManualPayment,
  markPaymentFailed: mocks.markPaymentFailed,
  retryFailedPayment: mocks.retryFailedPayment,
  refundPayment: mocks.refundPayment,
}));
vi.mock('@/lib/pusher/server', () => ({
  triggerOrderUpdated: mocks.triggerOrderUpdated,
  triggerPaymentUpdated: mocks.triggerPaymentUpdated,
}));
vi.mock('@/server/services/order-event-dispatch.service', () => ({
  dispatchCommittedOrderEvents: mocks.dispatchCommittedOrderEvents,
}));
vi.mock('@/server/services/order-internal-note.service', () => ({
  addOrderInternalNote: mocks.addOrderInternalNote,
}));

const input = {
  orderId: '4da03571-bffd-45ef-8c44-20686c487838',
  expectedVersion: 2,
};

const mutationResult = {
  orderId: input.orderId,
  storeId: 'store-a',
  status: 'CONFIRMED' as const,
  paymentStatus: 'PENDING' as const,
  version: 3,
  statusChangedAt: new Date('2026-08-18T12:05:00.000Z'),
  paymentUpdated: false,
  outboxEventIds: ['outbox-a'],
};

describe('ações administrativas de pedidos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActiveStoreContext.mockResolvedValue({
      session: {
        tenantId: 'tenant-a',
        tenantRole: 'MANAGER',
        permissionOverrides: {},
        userId: 'user-a',
        name: 'Gerente',
      },
      store: { id: 'store-a' },
    });
    mocks.acceptOrder.mockResolvedValue(mutationResult);
    mocks.completeOrder.mockResolvedValue({ ...mutationResult, status: 'DELIVERED' });
    mocks.cancelOrder.mockResolvedValue({ ...mutationResult, status: 'CANCELLED' });
    mocks.confirmManualPayment.mockResolvedValue({
      ...mutationResult,
      paymentStatus: 'PAID',
      paymentUpdated: true,
    });
    mocks.markPaymentFailed.mockResolvedValue({
      ...mutationResult,
      paymentStatus: 'FAILED',
      paymentUpdated: true,
    });
    mocks.retryFailedPayment.mockResolvedValue({
      ...mutationResult,
      paymentStatus: 'PENDING',
      paymentUpdated: true,
    });
    mocks.refundPayment.mockResolvedValue({
      ...mutationResult,
      paymentStatus: 'REFUNDED',
      paymentUpdated: true,
    });
    mocks.triggerOrderUpdated.mockResolvedValue({});
    mocks.triggerPaymentUpdated.mockResolvedValue({});
    mocks.dispatchCommittedOrderEvents.mockResolvedValue({ notificationPending: false });
    mocks.addOrderInternalNote.mockResolvedValue({
      ...mutationResult,
      noteId: 'note-a',
    });
  });

  it('valida o input antes de consultar sessão ou banco', async () => {
    const result = await acceptOrderAction({ orderId: 'inválido', expectedVersion: -1 });

    expect(result).toMatchObject({ success: false, error: { code: 'VALIDATION_ERROR' } });
    expect(mocks.requireActiveStoreContext).not.toHaveBeenCalled();
    expect(mocks.acceptOrder).not.toHaveBeenCalled();
  });

  it('aceite exige ACCEPT_ORDERS e passa somente contexto confiável ao serviço', async () => {
    const result = await acceptOrderAction(input);

    expect(result.success).toBe(true);
    expect(result).toMatchObject({
      success: true,
      data: { statusChangedAt: '2026-08-18T12:05:00.000Z' },
    });
    expect(mocks.requireActiveStoreContext).toHaveBeenCalledWith(Permission.ACCEPT_ORDERS);
    expect(mocks.acceptOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-a',
        storeId: 'store-a',
        userId: 'user-a',
      }),
      input,
    );
  });

  it('cancelamento exige CANCEL_ORDERS', async () => {
    await cancelOrderAction({ ...input, reasonCode: 'CUSTOMER_REQUEST' });

    expect(mocks.requireActiveStoreContext).toHaveBeenCalledWith(Permission.CANCEL_ORDERS);
  });

  it('conclusão exige COMPLETE_ORDERS', async () => {
    await completeOrderAction(input);

    expect(mocks.requireActiveStoreContext).toHaveBeenCalledWith(Permission.COMPLETE_ORDERS);
  });

  it('confirmação financeira exige CONFIRM_MANUAL_PAYMENT', async () => {
    await confirmPaymentAction(input);

    expect(mocks.requireActiveStoreContext).toHaveBeenCalledWith(Permission.CONFIRM_MANUAL_PAYMENT);
    expect(mocks.confirmManualPayment).toHaveBeenCalledOnce();
  });

  it('rejeição e reabertura financeira exigem CONFIRM_MANUAL_PAYMENT', async () => {
    await markPaymentFailedAction({
      ...input,
      reasonCode: 'PAYMENT_NOT_IDENTIFIED',
    });
    expect(mocks.requireActiveStoreContext).toHaveBeenLastCalledWith(
      Permission.CONFIRM_MANUAL_PAYMENT,
    );

    await retryFailedPaymentAction(input);
    expect(mocks.requireActiveStoreContext).toHaveBeenLastCalledWith(
      Permission.CONFIRM_MANUAL_PAYMENT,
    );
  });

  it('reembolso exige REFUND_PAYMENT', async () => {
    await refundPaymentAction({ ...input, reasonCode: 'CUSTOMER_REQUEST' });

    expect(mocks.requireActiveStoreContext).toHaveBeenCalledWith(Permission.REFUND_PAYMENT);
    expect(mocks.refundPayment).toHaveBeenCalledOnce();
  });

  it('observação interna exige permissão específica e contexto confiável', async () => {
    mocks.dispatchCommittedOrderEvents.mockImplementation(async ({ publishDirect }) => {
      await publishDirect();
      return { notificationPending: false };
    });
    const result = await addInternalOrderNoteAction({
      ...input,
      body: 'Confirmar retirada com o cliente.',
    });

    expect(result).toMatchObject({ success: true, data: { noteId: 'note-a', version: 3 } });
    expect(mocks.requireActiveStoreContext).toHaveBeenCalledWith(
      Permission.ADD_INTERNAL_ORDER_NOTE,
    );
    expect(mocks.addOrderInternalNote).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-a', storeId: 'store-a', userId: 'user-a' }),
      expect.objectContaining({ orderId: input.orderId, expectedVersion: 2 }),
    );
    expect(mocks.triggerOrderUpdated).toHaveBeenCalledWith('store-a', input.orderId, 'CONFIRMED', {
      notifyCustomer: false,
    });
  });

  it('falha do Pusher não transforma uma operação persistida em erro', async () => {
    mocks.dispatchCommittedOrderEvents.mockResolvedValue({ notificationPending: true });

    const result = await acceptOrderAction(input);

    expect(result).toMatchObject({
      success: true,
      data: {
        status: 'CONFIRMED',
        version: 3,
        notificationPending: true,
      },
    });
    expect(mocks.dispatchCommittedOrderEvents).toHaveBeenCalledWith(
      expect.objectContaining({ eventIds: ['outbox-a'] }),
    );
  });

  it('recusa a mudança quando a loja ativa não é mais a que a tela mostra', async () => {
    mocks.requireActiveStoreContext.mockClear();
    mocks.requireActiveStoreContext.mockRejectedValueOnce(new Error('A loja ativa mudou.'));
    const result = await acceptOrderAction({
      orderId: '11111111-1111-4111-8111-111111111111',
      expectedVersion: 1,
      expectedStoreId: 'store-a',
    });
    expect(result.success).toBe(false);
    expect(mocks.requireActiveStoreContext).toHaveBeenCalledWith(
      Permission.ACCEPT_ORDERS,
      'store-a',
    );
  });
});
