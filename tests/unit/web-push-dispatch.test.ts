import { describe, expect, it, vi } from 'vitest';

import { projectWebPushDispatch } from '@/server/services/web-push-dispatch.service';

function database(
  eventType: string,
  status: string,
  options: { paymentStatus?: string; cancellationReasonCode?: string } = {},
) {
  const orderId = '00000000-0000-4000-8000-000000000001';
  const transaction = {
    webPushDispatch: {
      upsert: vi.fn().mockResolvedValue({ id: 'dispatch-1', status: 'PENDING' }),
      update: vi.fn().mockResolvedValue({}),
    },
    orderPushSubscription: {
      findMany: vi
        .fn()
        .mockResolvedValue([{ id: 'association-1', webPushSubscriptionId: 'subscription-1' }]),
    },
    webPushDelivery: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
  const db = {
    orderOutboxEvent: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'event-1',
        tenantId: 'tenant-1',
        storeId: 'store-1',
        orderId,
        eventType,
        schemaVersion: 1,
        aggregateVersion: 2,
        occurredAt: new Date('2026-08-10T12:00:00Z'),
        payload: {
          orderId,
          orderNumber: 42,
          status,
          paymentStatus: options.paymentStatus ?? 'PENDING',
          version: 2,
          occurredAt: '2026-08-10T12:00:00.000Z',
        },
      }),
    },
    order: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ cancellationReasonCode: options.cancellationReasonCode ?? null }),
    },
    $transaction: vi.fn(async (callback: (tx: typeof transaction) => unknown) =>
      callback(transaction),
    ),
  };
  return { db, transaction };
}

describe('projeção Web Push', () => {
  it('materializa uma entrega por associação ativa de evento elegível', async () => {
    const { db, transaction } = database('ORDER_READY', 'READY');
    const result = await projectWebPushDispatch(db as never, 'event-1');

    expect(result).toEqual({ projected: true, deliveries: 1 });
    expect(transaction.webPushDelivery.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ orderStatus: 'READY', aggregateVersion: 2 })],
      skipDuplicates: true,
    });
    expect(transaction.webPushDispatch.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'PROCESSED' }) }),
    );
  });

  it('materializa a etapa de preparo', async () => {
    const { db, transaction } = database('ORDER_PREPARING', 'PREPARING');
    const result = await projectWebPushDispatch(db as never, 'event-1');

    expect(result).toEqual({ projected: true, deliveries: 1 });
    expect(transaction.webPushDelivery.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ orderStatus: 'PREPARING', aggregateVersion: 2 })],
      skipDuplicates: true,
    });
  });

  it.each([
    ['ORDER_CREATED', 'PENDING'],
    ['PAYMENT_UPDATED', 'CONFIRMED'],
    ['ORDER_READY', 'PREPARING'],
  ])('ignora evento/status fora da matriz: %s/%s', async (eventType, status) => {
    const { db } = database(eventType, status);
    expect(await projectWebPushDispatch(db as never, 'event-1')).toEqual({
      projected: false,
      reason: 'ineligible',
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('não avisa por push o cancelamento de um Pix que nem chegou a ser gerado', async () => {
    const { db, transaction } = database('ORDER_CANCELLED', 'CANCELLED', {
      paymentStatus: 'FAILED',
      cancellationReasonCode: 'ONLINE_PAYMENT_CREATION_FAILED',
    });
    const result = await projectWebPushDispatch(db as never, 'event-1');

    expect(result.projected).toBe(true);
    expect(transaction.orderPushSubscription.findMany).not.toHaveBeenCalled();
    expect(transaction.webPushDelivery.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [] }),
    );
    expect(transaction.webPushDispatch.update).toHaveBeenCalled();
  });

  it('continua avisando o cancelamento por Pix vencido', async () => {
    const { transaction, db } = database('ORDER_CANCELLED', 'CANCELLED', {
      paymentStatus: 'FAILED',
      cancellationReasonCode: 'PIX_EXPIRED',
    });
    const result = await projectWebPushDispatch(db as never, 'event-1');

    expect(result).toEqual({ projected: true, deliveries: 1 });
    expect(transaction.orderPushSubscription.findMany).toHaveBeenCalled();
  });
});
