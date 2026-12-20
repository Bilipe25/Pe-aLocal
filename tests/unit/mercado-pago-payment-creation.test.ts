import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createOrder: vi.fn(),
  cancelOrder: vi.fn(),
  workflowCancel: vi.fn(),
  getOrder: vi.fn(),
  searchOrders: vi.fn(),
  decryptCredential: vi.fn(),
  getOrdersCredential: vi.fn(),
  markReauthRequired: vi.fn(),
  restoreLoyalty: vi.fn(),
  db: {
    order: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    mercadoPagoPayment: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    paymentProviderAlert: {
      upsert: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/lib/mercado-pago/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/mercado-pago/client')>();
  return {
    ...original,
    createMercadoPagoPixOrder: mocks.createOrder,
    cancelMercadoPagoOrder: mocks.cancelOrder,
    getMercadoPagoOrder: mocks.getOrder,
    searchMercadoPagoOrders: mocks.searchOrders,
  };
});

vi.mock('@/lib/mercado-pago/config', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/mercado-pago/config')>();
  return {
    ...original,
    getMercadoPagoConfig: () => ({ encryptionKey: 'test-key', oauthEnvironment: 'sandbox' }),
  };
});

vi.mock('@/lib/mercado-pago/crypto', () => ({
  credentialAad: vi.fn(() => 'aad'),
  decryptCredential: mocks.decryptCredential,
}));

vi.mock('@/server/database/client', () => ({ getDb: () => mocks.db }));
vi.mock('@/server/services/order-workflow.service', () => ({
  cancelOrder: mocks.workflowCancel,
}));
vi.mock('@/server/services/loyalty.service', () => ({
  restoreLoyaltyRewardForCancelledOrder: mocks.restoreLoyalty,
}));

vi.mock('@/server/services/mercado-pago-connection.service', () => ({
  markMercadoPagoReauthRequired: mocks.markReauthRequired,
}));

vi.mock('@/server/services/mercado-pago-orders-credential.service', () => ({
  getMercadoPagoOrdersCredential: mocks.getOrdersCredential,
}));

import { MercadoPagoApiError } from '@/lib/mercado-pago/client';
import {
  completeCancellationAfterRefund,
  ensureMercadoPagoPixCreated,
  expireMercadoPagoPayment,
  reconcileMercadoPagoOrder,
  reconcileRecentMercadoPagoOrders,
  toStatementDescriptor,
  buildMercadoPagoPixOrderDetails,
} from '@/server/services/mercado-pago-payment.service';

const localCreation = {
  id: 'mp-local-1',
  tenantId: 'tenant-1',
  storeId: 'store-1',
  orderId: 'order-1',
  paymentId: 'payment-1',
  connectionId: 'connection-1',
  externalReference: 'pl_mp_opaque_reference',
  idempotencyKey: 'stable-idempotency-key',
  lastErrorCode: null,
  createdAt: new Date('2026-08-12T17:00:00.000Z'),
  credentialVersion: 1,
  payerEmailCiphertext: 'ciphertext',
  payerEmailIv: 'iv',
  providerOrderId: null,
  creationStatus: 'PENDING' as const,
  qrCode: null,
  ticketUrl: null,
  expiresAt: null,
  order: { total: 1234, status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING' },
  payment: { status: 'PENDING', provider: 'MERCADO_PAGO' },
  connection: { providerUserId: '321' },
};

const canonicalOrder = {
  id: 'ORD01JTEST',
  user_id: '321',
  external_reference: localCreation.externalReference,
  total_amount: '12.34',
  status: 'action_required',
  status_detail: 'waiting_payment',
  transactions: {
    payments: [
      {
        id: 'PAY01JTEST',
        amount: '12.34',
        status: 'action_required',
        status_detail: 'waiting_transfer',
        payment_method: { id: 'pix', type: 'bank_transfer', qr_code: '000201...' },
      },
    ],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOrdersCredential.mockResolvedValue({
    accessToken: 'APP_USR-access',
    expectedProviderUserId: '321',
    source: 'APPLICATION_TEST',
  });
  mocks.decryptCredential.mockResolvedValue('payer@example.test');
  mocks.db.mercadoPagoPayment.updateMany.mockResolvedValue({ count: 1 });
  mocks.db.order.findFirst.mockResolvedValue({ id: localCreation.orderId });
});

describe('Pix que expira sem pagamento', () => {
  it('cancela o pedido, devolve o benefício de fidelidade e emite ORDER_CANCELLED', async () => {
    const currentOrder = {
      id: localCreation.orderId,
      tenantId: localCreation.tenantId,
      storeId: localCreation.storeId,
      orderNumber: 48,
      total: 1234,
      status: 'AWAITING_PAYMENT',
      paymentStatus: 'PENDING',
      version: 0,
      scheduledFor: null,
      payment: { id: 'payment-1', status: 'PENDING', amount: 1234, provider: 'MERCADO_PAGO' },
      couponReservation: null,
      store: { settings: { estimatedTimeMinMinutes: 20, estimatedTimeMaxMinutes: 40 } },
    };
    mocks.db.mercadoPagoPayment.findUnique.mockResolvedValue({
      ...localCreation,
      order: currentOrder,
      payment: currentOrder.payment,
    });
    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(currentOrder),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      mercadoPagoPayment: { update: vi.fn().mockResolvedValue({}) },
      paymentProviderAlert: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      paymentStatusHistory: { create: vi.fn().mockResolvedValue({ id: 'payment-history-2' }) },
      orderStatusHistory: { create: vi.fn().mockResolvedValue({ id: 'order-history-2' }) },
      payment: { update: vi.fn().mockResolvedValue({}) },
      storeOfferUsage: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      auditLog: { create: vi.fn().mockResolvedValue({ id: 'audit-2' }) },
      orderOutboxEvent: {
        create: vi
          .fn()
          .mockResolvedValueOnce({ id: 'payment-event-2' })
          .mockResolvedValueOnce({ id: 'cancel-event-2' }),
      },
    };
    mocks.db.$transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    );

    const result = await reconcileMercadoPagoOrder(
      {
        ...canonicalOrder,
        currency: 'BRL',
        status: 'expired',
        status_detail: 'expired',
        transactions: {
          payments: [
            {
              ...canonicalOrder.transactions.payments[0],
              status: 'expired',
              status_detail: 'expired',
            },
          ],
        },
      },
      '321',
      'RECONCILIATION',
    );

    expect(result?.eventIds).toEqual(['payment-event-2', 'cancel-event-2']);
    expect(mocks.restoreLoyalty).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        tenantId: 'tenant-1',
        storeId: 'store-1',
        orderId: 'order-1',
      }),
    );
    expect(tx.orderOutboxEvent.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'ORDER_CANCELLED' }),
      }),
    );
  });
});

describe('criação idempotente do Pix Mercado Pago', () => {
  it('não cria cobrança quando o pedido já saiu do estado aguardando pagamento', async () => {
    mocks.db.mercadoPagoPayment.findUnique.mockResolvedValue({
      ...localCreation,
      order: { ...localCreation.order, status: 'CANCELLED', paymentStatus: 'CANCELLED' },
      payment: { ...localCreation.payment, status: 'CANCELLED' },
    });

    await expect(ensureMercadoPagoPixCreated(localCreation.id)).resolves.toBeNull();

    expect(mocks.createOrder).not.toHaveBeenCalled();
    expect(mocks.getOrdersCredential).not.toHaveBeenCalled();
  });

  it('revalida o estado imediatamente antes do POST ao provedor', async () => {
    mocks.db.mercadoPagoPayment.findUnique.mockResolvedValue(localCreation);
    mocks.db.order.findFirst.mockResolvedValue(null);

    await expect(ensureMercadoPagoPixCreated(localCreation.id)).resolves.toBeNull();

    expect(mocks.createOrder).not.toHaveBeenCalled();
  });

  it('se o Mercado Pago recusar os dados extras, tenta de novo só com o essencial', async () => {
    mocks.db.mercadoPagoPayment.findUnique.mockResolvedValue(localCreation);
    mocks.db.order.findUnique.mockResolvedValue(null);
    mocks.createOrder
      .mockRejectedValueOnce(
        new MercadoPagoApiError('recusado', 400, 'unsupported_properties', null, [
          { code: 'unsupported_properties', path: 'items' },
        ]),
      )
      .mockRejectedValueOnce(
        new MercadoPagoApiError('conflito', 409, 'idempotency_key_already_used'),
      );
    mocks.searchOrders.mockResolvedValue({ data: [] });

    await ensureMercadoPagoPixCreated(localCreation.id, { deviceSessionId: 'device-123456' });

    expect(mocks.createOrder).toHaveBeenCalledTimes(2);
    expect(mocks.createOrder.mock.calls[0]![0].details).toBeDefined();
    expect(mocks.createOrder.mock.calls[1]![0].details).toBeUndefined();
  });

  it('em 409 pesquisa a external_reference e não repete o POST', async () => {
    mocks.db.mercadoPagoPayment.findUnique.mockResolvedValue(localCreation);
    mocks.createOrder.mockRejectedValue(
      new MercadoPagoApiError('conflito', 409, 'idempotency_key_already_used'),
    );
    mocks.searchOrders.mockResolvedValue({ data: [] });

    await expect(ensureMercadoPagoPixCreated(localCreation.id)).resolves.toBeNull();

    expect(mocks.createOrder).toHaveBeenCalledOnce();
    expect(mocks.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ environment: 'sandbox' }),
    );
    expect(mocks.searchOrders).toHaveBeenCalledOnce();
    expect(mocks.db.mercadoPagoPayment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: localCreation.id }),
        data: expect.objectContaining({ creationStatus: 'RETRYABLE_ERROR' }),
      }),
    );
  });

  it('consulta a referência e troca a chave antes de repetir idempotency_validation_failed', async () => {
    mocks.db.mercadoPagoPayment.findUnique.mockResolvedValue(localCreation);
    mocks.createOrder
      .mockRejectedValueOnce(
        new MercadoPagoApiError('chave inválida', 400, 'idempotency_validation_failed'),
      )
      .mockRejectedValueOnce(new TypeError('network unavailable'));
    mocks.searchOrders.mockResolvedValue({ data: [] });

    await expect(ensureMercadoPagoPixCreated(localCreation.id)).resolves.toBeNull();

    expect(mocks.searchOrders).toHaveBeenCalledTimes(2);
    expect(mocks.searchOrders.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.createOrder.mock.invocationCallOrder[1],
    );
    expect(mocks.createOrder).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ idempotencyKey: 'stable-idempotency-key' }),
    );
    expect(mocks.createOrder).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ idempotencyKey: expect.stringMatching(/^pl_[0-9a-f-]{36}$/u) }),
    );
    expect(mocks.db.mercadoPagoPayment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ idempotencyKey: 'stable-idempotency-key' }),
        data: expect.objectContaining({
          idempotencyKey: expect.stringMatching(/^pl_[0-9a-f-]{36}$/u),
        }),
      }),
    );
  });

  it('retoma um erro ambíguo pela external_reference antes de qualquer novo POST', async () => {
    const retryableLocal = { ...localCreation, creationStatus: 'RETRYABLE_ERROR' as const };
    const reconcileLocal = {
      ...retryableLocal,
      connection: { providerUserId: '321' },
      order: {
        id: localCreation.orderId,
        tenantId: localCreation.tenantId,
        storeId: localCreation.storeId,
        orderNumber: 42,
        total: 1234,
        status: 'AWAITING_PAYMENT',
        paymentStatus: 'PENDING',
        version: 1,
      },
      payment: { id: 'payment-1', status: 'PENDING', amount: 1234, provider: 'MERCADO_PAGO' },
    };
    const currentOrder = {
      ...reconcileLocal.order,
      payment: reconcileLocal.payment,
    };
    mocks.db.mercadoPagoPayment.findUnique
      .mockResolvedValueOnce(retryableLocal)
      .mockResolvedValueOnce(reconcileLocal);
    mocks.searchOrders.mockResolvedValue({ data: [canonicalOrder] });
    const tx = {
      order: { findFirst: vi.fn().mockResolvedValue(currentOrder) },
      mercadoPagoPayment: { update: vi.fn().mockResolvedValue(retryableLocal) },
      paymentProviderAlert: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    };
    mocks.db.$transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    );

    await expect(ensureMercadoPagoPixCreated(localCreation.id)).resolves.toMatchObject({
      orderId: localCreation.orderId,
      paymentStatus: 'PENDING',
      becameActionable: false,
    });

    expect(mocks.searchOrders).toHaveBeenCalledOnce();
    expect(mocks.createOrder).not.toHaveBeenCalled();
    expect(tx.paymentProviderAlert.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'OPEN',
          code: { startsWith: 'ORDER_CREATE_' },
        }),
      }),
    );
  });

  it('marca reconciliação como SYSTEM e reserva ORDER_CREATED ao pedido acionável', async () => {
    const local = {
      ...localCreation,
      order: {
        id: localCreation.orderId,
        tenantId: localCreation.tenantId,
        storeId: localCreation.storeId,
        orderNumber: 47,
        total: 1234,
        status: 'AWAITING_PAYMENT',
        paymentStatus: 'PENDING',
        version: 0,
      },
      payment: { id: 'payment-1', status: 'PENDING', amount: 1234, provider: 'MERCADO_PAGO' },
    };
    const currentOrder = {
      ...local.order,
      payment: local.payment,
      couponReservation: null,
      store: {
        settings: { estimatedTimeMinMinutes: 20, estimatedTimeMaxMinutes: 40 },
      },
    };
    mocks.db.mercadoPagoPayment.findUnique.mockResolvedValue(local);
    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(currentOrder),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      mercadoPagoPayment: { update: vi.fn().mockResolvedValue(local) },
      paymentProviderAlert: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      paymentStatusHistory: { create: vi.fn().mockResolvedValue({ id: 'payment-history-1' }) },
      orderStatusHistory: { create: vi.fn().mockResolvedValue({ id: 'order-history-1' }) },
      payment: { update: vi.fn().mockResolvedValue(local.payment) },
      auditLog: {
        create: vi
          .fn()
          .mockResolvedValueOnce({ id: 'provider-audit-1' })
          .mockResolvedValueOnce({ id: 'order-audit-1' }),
      },
      orderOutboxEvent: {
        create: vi
          .fn()
          .mockResolvedValueOnce({ id: 'payment-event-1' })
          .mockResolvedValueOnce({ id: 'order-event-1' }),
      },
    };
    mocks.db.$transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    );

    await expect(
      reconcileMercadoPagoOrder(
        {
          ...canonicalOrder,
          currency: 'BRL',
          status: 'processed',
          status_detail: 'accredited',
          total_paid_amount: '12.34',
          transactions: {
            payments: [
              {
                ...canonicalOrder.transactions.payments[0],
                status: 'processed',
                status_detail: 'accredited',
                paid_amount: '12.34',
              },
            ],
          },
        },
        '321',
        'RECONCILIATION',
      ),
    ).resolves.toMatchObject({
      paymentStatus: 'PAID',
      becameActionable: true,
      eventIds: ['payment-event-1', 'order-event-1'],
    });

    expect(tx.paymentStatusHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ source: 'SYSTEM' }) }),
    );
    expect(tx.orderStatusHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ source: 'SYSTEM' }) }),
    );
    expect(tx.auditLog.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'ORDER_CREATED',
          metadata: expect.objectContaining({
            source: 'RECONCILIATION',
            lifecycle: 'BECAME_ACTIONABLE_AFTER_PAYMENT',
          }),
        }),
      }),
    );
    expect(tx.orderOutboxEvent.create).toHaveBeenCalledTimes(2);
  });
});

describe('encerramento do Pix vencido', () => {
  const expiresAt = new Date('2026-08-12T17:30:00.000Z');
  const expiredLocal = {
    ...localCreation,
    providerOrderId: 'ORD01JTEST',
    creationStatus: 'CREATED' as const,
    expiresAt,
  };
  // Transação "vazia": a conciliação não acha o pedido e o encerramento não
  // acha o pagamento. Basta para saber qual caminho foi seguido.
  const tx = {
    order: { findFirst: vi.fn() },
    mercadoPagoPayment: { findUnique: vi.fn() },
  };

  beforeEach(() => {
    mocks.db.mercadoPagoPayment.findUnique.mockResolvedValue(expiredLocal);
    mocks.getOrder.mockResolvedValue(canonicalOrder);
    tx.order.findFirst.mockResolvedValue(null);
    tx.mercadoPagoPayment.findUnique.mockResolvedValue(null);
    mocks.db.$transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    );
  });

  it('cancela a cobrança no Mercado Pago antes de encerrar o pedido', async () => {
    mocks.cancelOrder.mockResolvedValue({ id: 'ORD01JTEST', status: 'canceled' });

    await expireMercadoPagoPayment(expiredLocal.id, new Date(expiresAt.getTime() + 4 * 60_000));

    expect(mocks.cancelOrder).toHaveBeenCalledWith({
      accessToken: 'APP_USR-access',
      orderId: 'ORD01JTEST',
      idempotencyKey: 'cancel-mp-local-1',
    });
    expect(tx.mercadoPagoPayment.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: expiredLocal.id } }),
    );
  });

  it('não encerra o pedido quando o provedor recusa o cancelamento e o Pix segue pendente', async () => {
    mocks.cancelOrder.mockRejectedValue(new MercadoPagoApiError('recusado', 409, 'conflict'));

    await expect(
      expireMercadoPagoPayment(expiredLocal.id, new Date(expiresAt.getTime() + 4 * 60_000)),
    ).resolves.toBeNull();

    expect(mocks.getOrder).toHaveBeenCalledTimes(2);
    expect(tx.mercadoPagoPayment.findUnique).not.toHaveBeenCalled();
  });

  it('depois do limite final encerra mesmo assim e deixa um alerta para a loja', async () => {
    mocks.cancelOrder.mockRejectedValue(new MercadoPagoApiError('recusado', 409, 'conflict'));

    await expireMercadoPagoPayment(expiredLocal.id, new Date(expiresAt.getTime() + 3 * 3_600_000));

    expect(mocks.db.paymentProviderAlert.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ code: 'EXPIRY_UNCONFIRMED', orderId: 'order-1' }),
      }),
    );
    expect(tx.mercadoPagoPayment.findUnique).toHaveBeenCalled();
  });
});

describe('cancelamento depois do reembolso confirmado', () => {
  const pending = {
    id: 'mp-local-1',
    tenantId: 'tenant-1',
    storeId: 'store-1',
    cancelAfterRefundReasonCode: 'CUSTOMER_REQUEST',
    cancelAfterRefundNote: null,
    cancelAfterRefundRequestedById: 'user-1',
    cancelAfterRefundRequestedByName: 'Ana',
    order: { status: 'PREPARING', paymentStatus: 'REFUNDED', version: 7 },
  };

  it('cancela o pedido com o motivo e a pessoa que pediram o reembolso', async () => {
    mocks.db.mercadoPagoPayment.findFirst.mockResolvedValue(pending);
    mocks.workflowCancel.mockResolvedValue({ outboxEventIds: ['event-1'] });

    await expect(completeCancellationAfterRefund('order-1')).resolves.toEqual(['event-1']);

    expect(mocks.workflowCancel).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', userName: 'Ana', storeId: 'store-1' }),
      expect.objectContaining({
        orderId: 'order-1',
        expectedVersion: 7,
        reasonCode: 'CUSTOMER_REQUEST',
      }),
    );
    expect(mocks.db.mercadoPagoPayment.update).toHaveBeenCalledWith({
      where: { id: 'mp-local-1' },
      data: expect.objectContaining({ cancelAfterRefundRequestedAt: null }),
    });
  });

  it('não faz nada enquanto o reembolso não estiver confirmado', async () => {
    mocks.db.mercadoPagoPayment.findFirst.mockResolvedValue({
      ...pending,
      order: { ...pending.order, paymentStatus: 'PAID' },
    });

    await expect(completeCancellationAfterRefund('order-1')).resolves.toEqual([]);
    expect(mocks.workflowCancel).not.toHaveBeenCalled();
  });

  it('avisa a loja quando o pedido mudou e não pôde ser cancelado', async () => {
    mocks.db.mercadoPagoPayment.findFirst.mockResolvedValue(pending);
    mocks.workflowCancel.mockRejectedValue(new Error('conflito'));

    await expect(completeCancellationAfterRefund('order-1')).resolves.toEqual([]);
    expect(mocks.db.paymentProviderAlert.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ code: 'CANCEL_AFTER_REFUND_FAILED' }),
      }),
    );
  });
});

describe('conciliação diária com o Mercado Pago', () => {
  const now = new Date('2026-12-20T06:05:00.000Z');
  const tx = {
    order: { findFirst: vi.fn() },
    mercadoPagoPayment: { findUnique: vi.fn() },
  };

  beforeEach(() => {
    mocks.db.mercadoPagoPayment.findMany.mockResolvedValue([{ id: 'mp-local-1' }]);
    mocks.db.mercadoPagoPayment.findUnique.mockResolvedValue({
      ...localCreation,
      providerOrderId: 'ORD01JTEST',
      creationStatus: 'CREATED',
    });
    mocks.db.mercadoPagoPayment.update.mockResolvedValue({});
    tx.order.findFirst.mockResolvedValue(null);
    mocks.db.$transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    );
  });

  it('busca só cobranças dos últimos 2 dias sem conferência nas últimas 6 horas', async () => {
    mocks.getOrder.mockResolvedValue(canonicalOrder);

    const result = await reconcileRecentMercadoPagoOrders({ now, limit: 50 });

    expect(mocks.db.mercadoPagoPayment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 50,
        where: {
          providerOrderId: { not: null },
          createdAt: { gte: new Date('2026-12-18T06:05:00.000Z') },
          OR: [
            { lastSyncedAt: null },
            { lastSyncedAt: { lt: new Date('2026-12-20T00:05:00.000Z') } },
          ],
        },
      }),
    );
    expect(mocks.getOrder).toHaveBeenCalledWith({
      accessToken: 'APP_USR-access',
      orderId: 'ORD01JTEST',
    });
    expect(result).toMatchObject({ candidates: 1, checked: 1, failed: 0 });
  });

  it('marca como conferida mesmo quando o Mercado Pago falha, para a fila andar', async () => {
    mocks.getOrder.mockRejectedValue(new MercadoPagoApiError('fora do ar', 503, 'unavailable'));

    const result = await reconcileRecentMercadoPagoOrders({ now });

    expect(result).toMatchObject({ checked: 0, failed: 1 });
    expect(mocks.db.mercadoPagoPayment.update).toHaveBeenCalledWith({
      where: { id: 'mp-local-1' },
      data: { lastSyncedAt: expect.any(Date) },
    });
  });
});

describe('Pix recusado na criação', () => {
  // Transação genérica: qualquer chamada responde "1 linha"; o teste só
  // observa o motivo gravado no pedido e o alerta.
  function permissiveTx(current: Record<string, unknown>) {
    const calls: Record<string, ReturnType<typeof vi.fn>> = {};
    const tx = new Proxy({} as Record<string, unknown>, {
      get: (_target, model: string) =>
        new Proxy({} as Record<string, unknown>, {
          get: (_inner, method: string) => {
            const key = `${model}.${method}`;
            calls[key] ??= vi.fn(async () =>
              key === 'order.findFirst'
                ? current
                : method === 'findMany'
                  ? []
                  : { count: 1, id: 'x' },
            );
            return calls[key];
          },
        }),
    });
    return { tx, calls };
  }

  const current = {
    id: 'order-1',
    tenantId: 'tenant-1',
    storeId: 'store-1',
    orderNumber: 77,
    total: 1234,
    status: 'AWAITING_PAYMENT',
    paymentStatus: 'PENDING',
    version: 1,
    scheduledFor: null,
    payment: { id: 'payment-1', status: 'PENDING', amount: 1234, provider: 'MERCADO_PAGO' },
    couponReservation: null,
    store: { settings: null },
  };
  const failedOrder = {
    ...canonicalOrder,
    status: 'failed',
    status_detail: 'failed',
    transactions: {
      payments: [
        {
          id: 'PAY01JTEST',
          amount: '12.34',
          status: 'failed',
          status_detail: 'failed',
          payment_method: { id: 'pix', type: 'bank_transfer' },
        },
      ],
    },
  };

  it('cancela como "não foi possível gerar o Pix" e avisa a loja, não como pagamento não identificado', async () => {
    mocks.db.mercadoPagoPayment.findFirst.mockResolvedValue({
      ...localCreation,
      providerOrderId: 'ORD01JTEST',
    });
    const { tx, calls } = permissiveTx(current);
    mocks.db.$transaction.mockImplementation(async (callback: (client: unknown) => unknown) =>
      callback(tx),
    );

    await reconcileMercadoPagoOrder(failedOrder as never, '321').catch(() => undefined);

    expect(calls['order.updateMany']).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ cancellationReasonCode: 'ONLINE_PAYMENT_CREATION_FAILED' }),
      }),
    );
    expect(calls['paymentProviderAlert.upsert']).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ code: 'ORDER_CREATE_REJECTED' }),
      }),
    );
  });
});

describe('dados do pedido enviados ao Mercado Pago', () => {
  const order = {
    orderNumber: 77,
    total: 5000,
    deliveryFee: 500,
    customerName: 'Gabriel Felipe Souza',
    customer: { createdAt: new Date('2026-01-02T03:04:05.000Z') },
    store: { name: 'Burger do Zé!' },
    items: [
      { productId: 'p1', productName: 'Batata Frita', quantity: 4, itemTotal: 4000 },
      { productId: 'p2', productName: 'Coca-Cola 350ml', quantity: 1, itemTotal: 500 },
    ],
  };

  it('nome da loja na fatura sem acento nem símbolo, até 22 letras', () => {
    expect(toStatementDescriptor('Burger do Zé!')).toBe('BURGER DO ZE');
    expect(toStatementDescriptor('Pizzaria Muito Grande da Esquina')).toBe('PIZZARIA MUITO GRANDE');
    expect(toStatementDescriptor('***')).toBeUndefined();
  });

  it('envia itens, taxa de entrega, comprador e data de cadastro quando a soma bate', async () => {
    mocks.db.order.findUnique.mockResolvedValue(order);

    const details = await buildMercadoPagoPixOrderDetails('order-1', 'device-123456');

    expect(details).toEqual({
      items: [
        {
          title: 'Batata Frita',
          quantity: 4,
          unitPrice: '10.00',
          categoryId: 'food',
          externalCode: 'p1',
        },
        {
          title: 'Coca-Cola 350ml',
          quantity: 1,
          unitPrice: '5.00',
          categoryId: 'food',
          externalCode: 'p2',
        },
        { title: 'Taxa de entrega', quantity: 1, unitPrice: '5.00', categoryId: 'services' },
      ],
      payerFirstName: 'Gabriel',
      payerLastName: 'Felipe Souza',
      payerRegistrationDate: '2026-01-02T03:04:05.000Z',
      deviceSessionId: 'device-123456',
    });
  });

  it('com desconto manda um item único com o total, para os valores baterem', async () => {
    mocks.db.order.findUnique.mockResolvedValue({ ...order, total: 4500, customer: null });

    const details = await buildMercadoPagoPixOrderDetails('order-1');

    expect(details.items).toEqual([
      { title: 'Pedido #77 - Burger do Zé!', quantity: 1, unitPrice: '45.00', categoryId: 'food' },
    ]);
    expect(details.payerRegistrationDate).toBeUndefined();
  });
});
