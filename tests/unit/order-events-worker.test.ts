import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  disconnect: vi.fn(),
  createDatabaseClient: vi.fn(),
  createOrderEventPublisher: vi.fn(),
  createOperationalEventPublisher: vi.fn(),
  processOrderOutboxMessage: vi.fn(),
  processOperationalOutboxMessage: vi.fn(),
  purgeProcessedOperationalOutboxEvents: vi.fn(),
  relayPendingOrderOutboxEvents: vi.fn(),
  relayPendingOperationalOutboxEvents: vi.fn(),
  queueExpiringLoyaltyNotifications: vi.fn(),
  purgeProcessedOrderOutboxEvents: vi.fn(),
  purgeResolvedOrderOperationalSlaAlerts: vi.fn(),
  reconcileOrderOperationalSlaAlerts: vi.fn(),
  resolveInactiveOrderOperationalSlaAlerts: vi.fn(),
  processPendingOrderOperationalSlaDeliveries: vi.fn(),
  projectWebPushDispatch: vi.fn(),
  reconcileWebPushDispatches: vi.fn(),
  processPendingWebPushDeliveries: vi.fn(),
  processWebPushDeliveriesForEvent: vi.fn(),
  projectStoreWebPushDispatch: vi.fn(),
  reconcileStoreWebPushDispatches: vi.fn(),
  processPendingStoreWebPushDeliveries: vi.fn(),
  processStoreWebPushDeliveriesForEvent: vi.fn(),
  sendStoreStaffPushTest: vi.fn(),
  revokeExpiredWebPushSubscriptions: vi.fn(),
  readWebPushSenderConfig: vi.fn(),
  runStoreBillingCycle: vi.fn(),
  runNotificationPushes: vi.fn(),
  runStoreNotificationSweep: vi.fn(),
  notifyStoresAboutStoppedPrinting: vi.fn(),
  sendWebPushNotification: vi.fn(),
}));

vi.mock('@/server/database/factory', () => ({
  createDatabaseClient: mocks.createDatabaseClient,
}));
vi.mock('@/lib/pusher/order-event-publisher', () => ({
  createOrderEventPublisher: mocks.createOrderEventPublisher,
  createOperationalEventPublisher: mocks.createOperationalEventPublisher,
}));
vi.mock('@/server/services/order-outbox-processor', () => ({
  processOrderOutboxMessage: mocks.processOrderOutboxMessage,
  relayPendingOrderOutboxEvents: mocks.relayPendingOrderOutboxEvents,
}));
vi.mock('@/server/services/operational-outbox.service', () => ({
  purgeProcessedOperationalOutboxEvents: mocks.purgeProcessedOperationalOutboxEvents,
  processOperationalOutboxMessage: mocks.processOperationalOutboxMessage,
  relayPendingOperationalOutboxEvents: mocks.relayPendingOperationalOutboxEvents,
}));
vi.mock('@/server/services/loyalty.service', () => ({
  queueExpiringLoyaltyNotifications: mocks.queueExpiringLoyaltyNotifications,
}));
vi.mock('@/server/services/order-outbox-retention', () => ({
  purgeProcessedOrderOutboxEvents: mocks.purgeProcessedOrderOutboxEvents,
}));
vi.mock('@/server/services/order-operational-sla-alert.service', () => ({
  purgeResolvedOrderOperationalSlaAlerts: mocks.purgeResolvedOrderOperationalSlaAlerts,
  reconcileOrderOperationalSlaAlerts: mocks.reconcileOrderOperationalSlaAlerts,
  resolveInactiveOrderOperationalSlaAlerts: mocks.resolveInactiveOrderOperationalSlaAlerts,
}));
vi.mock('@/server/services/order-operational-sla-delivery.service', () => ({
  processPendingOrderOperationalSlaDeliveries: mocks.processPendingOrderOperationalSlaDeliveries,
}));
vi.mock('@/server/services/web-push-dispatch.service', () => ({
  projectWebPushDispatch: mocks.projectWebPushDispatch,
  reconcileWebPushDispatches: mocks.reconcileWebPushDispatches,
}));
vi.mock('@/server/services/web-push-delivery.service', () => ({
  processPendingWebPushDeliveries: mocks.processPendingWebPushDeliveries,
  processWebPushDeliveriesForEvent: mocks.processWebPushDeliveriesForEvent,
}));
vi.mock('@/server/services/store-web-push-dispatch.service', () => ({
  projectStoreWebPushDispatch: mocks.projectStoreWebPushDispatch,
  reconcileStoreWebPushDispatches: mocks.reconcileStoreWebPushDispatches,
}));
vi.mock('@/server/services/store-web-push-delivery.service', () => ({
  processPendingStoreWebPushDeliveries: mocks.processPendingStoreWebPushDeliveries,
  processStoreWebPushDeliveriesForEvent: mocks.processStoreWebPushDeliveriesForEvent,
  sendStoreStaffPushTest: mocks.sendStoreStaffPushTest,
}));
vi.mock('@/server/services/web-push-revocation.service', () => ({
  revokeExpiredWebPushSubscriptions: mocks.revokeExpiredWebPushSubscriptions,
}));
vi.mock('@/server/services/web-push-sender', () => ({
  readWebPushSenderConfig: mocks.readWebPushSenderConfig,
  sendWebPushNotification: mocks.sendWebPushNotification,
  webPushFailure: () => ({ message: 'push_http_410' }),
}));
vi.mock('@/server/services/store-notification-push.service', () => ({
  runNotificationPushes: mocks.runNotificationPushes,
}));
vi.mock('@/server/services/store-notification-sweep.service', () => ({
  runStoreNotificationSweep: mocks.runStoreNotificationSweep,
}));
vi.mock('@/server/services/printing-stopped-push.service', () => ({
  notifyStoresAboutStoppedPrinting: mocks.notifyStoresAboutStoppedPrinting,
}));
vi.mock('@/server/services/store-billing-cycle.service', () => ({
  runStoreBillingCycle: mocks.runStoreBillingCycle,
}));

import worker from '../../workers/order-events/worker';

const eventId = '00000000-0000-4000-8000-000000000001';
const secondEventId = '00000000-0000-4000-8000-000000000002';
const orderId = '00000000-0000-4000-8000-000000000010';

function database() {
  return {
    $disconnect: mocks.disconnect,
    order: { findUnique: vi.fn().mockResolvedValue({ publicToken: 'public-token' }) },
    orderOutboxEvent: {
      findMany: vi.fn().mockResolvedValue([{ id: eventId, orderId, aggregateVersion: 1 }]),
    },
    operationalOutboxEvent: { findMany: vi.fn().mockResolvedValue([]) },
  };
}

function environment() {
  return {
    HYPERDRIVE: { connectionString: 'postgresql://local' },
    HYPERDRIVE_FRESH: { connectionString: 'postgresql://local-fresh' },
    ORDER_OUTBOX_QUEUE: { sendBatch: vi.fn() },
    ORDER_OUTBOX_DLQ: { send: vi.fn().mockResolvedValue(undefined) },
    PUSHER_APP_ID: 'app',
    PUSHER_KEY: 'key',
    PUSHER_SECRET: 'secret',
    PUSHER_CLUSTER: 'cluster',
    ORDER_OUTBOX_RELAY_ENABLED: 'false',
    ORDER_OUTBOX_RETENTION_ENABLED: 'false',
    ORDER_OUTBOX_RETENTION_DAYS: '30',
  };
}

function queueMessage(id: string, queueEventId: string) {
  return {
    id,
    body: { eventId: queueEventId, schemaVersion: 1 },
    attempts: 5,
    ack: vi.fn(),
    retry: vi.fn(),
  };
}

function batch() {
  const message = queueMessage('message-a', eventId);
  return { messages: [message], message, retryAll: vi.fn() };
}

describe('order events worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.disconnect.mockResolvedValue(undefined);
    mocks.createDatabaseClient.mockReturnValue(database());
    mocks.createOrderEventPublisher.mockReturnValue({ publish: vi.fn() });
    mocks.createOperationalEventPublisher.mockReturnValue({ publish: vi.fn() });
    mocks.purgeProcessedOperationalOutboxEvents.mockResolvedValue({
      deleted: 0,
      retentionDays: 30,
    });
    mocks.purgeProcessedOrderOutboxEvents.mockResolvedValue({
      deleted: 0,
      retentionDays: 30,
    });
    mocks.purgeResolvedOrderOperationalSlaAlerts.mockResolvedValue({
      deleted: 0,
      retentionDays: 30,
    });
    mocks.reconcileOrderOperationalSlaAlerts.mockResolvedValue({
      candidates: 0,
      created: 0,
      deliveries: 0,
      durationMs: 1,
    });
    mocks.resolveInactiveOrderOperationalSlaAlerts.mockResolvedValue({ resolved: 0 });
    mocks.processPendingOrderOperationalSlaDeliveries.mockResolvedValue({
      candidates: 0,
      outcomes: {},
    });
    mocks.projectWebPushDispatch.mockResolvedValue({ projected: true, deliveries: 1 });
    mocks.processWebPushDeliveriesForEvent.mockResolvedValue({
      candidates: 1,
      outcomes: { sent: 1 },
    });
    mocks.projectStoreWebPushDispatch.mockResolvedValue({ projected: true, deliveries: 1 });
    mocks.processStoreWebPushDeliveriesForEvent.mockResolvedValue({
      candidates: 1,
      outcomes: { sent: 1 },
    });
    mocks.revokeExpiredWebPushSubscriptions.mockResolvedValue({ revoked: 0 });
    mocks.readWebPushSenderConfig.mockReturnValue(null);
    mocks.queueExpiringLoyaltyNotifications.mockResolvedValue({ queued: 0, now: new Date(0) });
  });

  it('envia falha terminal explicitamente à DLQ antes de confirmar', async () => {
    const env = environment();
    const input = batch();
    mocks.processOrderOutboxMessage.mockResolvedValue({ action: 'dead-letter', eventId });

    await worker.queue(input as never, env as never);

    expect(env.ORDER_OUTBOX_DLQ.send).toHaveBeenCalledWith(input.message.body, {
      contentType: 'json',
    });
    expect(input.message.ack).toHaveBeenCalledOnce();
    expect(input.message.retry).not.toHaveBeenCalled();
    expect(mocks.disconnect).toHaveBeenCalledOnce();
  });

  it('mantém a mensagem sem ack quando o envio à DLQ falha', async () => {
    const env = environment();
    const input = batch();
    env.ORDER_OUTBOX_DLQ.send.mockRejectedValue(new Error('DLQ unavailable'));
    mocks.processOrderOutboxMessage.mockResolvedValue({ action: 'dead-letter', eventId });

    await worker.queue(input as never, env as never);

    expect(input.message.ack).not.toHaveBeenCalled();
    expect(input.message.retry).toHaveBeenCalledWith({ delaySeconds: 30 });
  });

  it('reagenda o lote quando a configuração obrigatória está ausente', async () => {
    const env = environment();
    const input = batch();
    env.PUSHER_SECRET = '';

    await worker.queue(input as never, env as never);

    expect(input.retryAll).toHaveBeenCalledWith({ delaySeconds: 30 });
    expect(mocks.processOrderOutboxMessage).not.toHaveBeenCalled();
  });

  it('processa versões do mesmo pedido em ordem, mesmo quando o lote chega invertido', async () => {
    const db = database();
    db.orderOutboxEvent.findMany.mockResolvedValue([
      { id: eventId, orderId, aggregateVersion: 1 },
      { id: secondEventId, orderId, aggregateVersion: 2 },
    ]);
    mocks.createDatabaseClient.mockReturnValue(db);
    const first = queueMessage('message-v2', secondEventId);
    const second = queueMessage('message-v1', eventId);
    const processed: string[] = [];
    mocks.processOrderOutboxMessage.mockImplementation(async (_db, _publisher, body) => {
      processed.push(body.eventId);
      return { action: 'ack', eventId: body.eventId };
    });

    await worker.queue(
      { messages: [first, second], retryAll: vi.fn() } as never,
      environment() as never,
    );

    expect(processed).toEqual([eventId, secondEventId]);
    expect(first.ack).toHaveBeenCalledOnce();
    expect(second.ack).toHaveBeenCalledOnce();
  });

  it('não ultrapassa uma versão do agregado que precisa ser reprocessada', async () => {
    const db = database();
    db.orderOutboxEvent.findMany.mockResolvedValue([
      { id: eventId, orderId, aggregateVersion: 1 },
      { id: secondEventId, orderId, aggregateVersion: 2 },
    ]);
    mocks.createDatabaseClient.mockReturnValue(db);
    const first = queueMessage('message-v1', eventId);
    const second = queueMessage('message-v2', secondEventId);
    mocks.processOrderOutboxMessage.mockResolvedValue({
      action: 'retry',
      eventId,
      delaySeconds: 10,
    });

    await worker.queue(
      { messages: [first, second], retryAll: vi.fn() } as never,
      environment() as never,
    );

    expect(mocks.processOrderOutboxMessage).toHaveBeenCalledOnce();
    expect(first.retry).toHaveBeenCalledWith({ delaySeconds: 10 });
    expect(second.retry).toHaveBeenCalledWith({ delaySeconds: 10 });
  });

  it('envia Web Push antes do Pusher e mesmo quando o outbox precisa de retry', async () => {
    const env = { ...environment(), WEB_PUSH_ENABLED: 'true' };
    const input = batch();
    const senderConfig = {
      publicKey: 'public',
      privateKey: 'private',
      subject: 'mailto:test@test',
    };
    mocks.readWebPushSenderConfig.mockReturnValue(senderConfig);
    mocks.processOrderOutboxMessage.mockResolvedValue({
      action: 'retry',
      eventId,
      delaySeconds: 10,
    });

    await worker.queue(input as never, env as never);

    expect(mocks.projectWebPushDispatch).toHaveBeenCalledWith(expect.anything(), eventId);
    expect(mocks.processWebPushDeliveriesForEvent).toHaveBeenCalledWith(
      expect.anything(),
      senderConfig,
      eventId,
    );
    expect(mocks.processWebPushDeliveriesForEvent.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.processOrderOutboxMessage.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
    );
    expect(input.message.retry).toHaveBeenCalledWith({ delaySeconds: 10 });
  });

  it('mantÃ©m Merchant Push independente do consumidor e do Pusher', async () => {
    const env = { ...environment(), MERCHANT_WEB_PUSH_ENABLED: 'true' };
    const input = batch();
    const senderConfig = {
      publicKey: 'public',
      privateKey: 'private',
      subject: 'mailto:test@test',
    };
    mocks.readWebPushSenderConfig.mockReturnValue(senderConfig);
    mocks.projectStoreWebPushDispatch.mockRejectedValue(new Error('merchant unavailable'));
    mocks.processOrderOutboxMessage.mockResolvedValue({ action: 'ack', eventId });

    await worker.queue(input as never, env as never);

    expect(mocks.projectStoreWebPushDispatch).toHaveBeenCalledWith(expect.anything(), eventId);
    expect(mocks.projectWebPushDispatch).not.toHaveBeenCalled();
    expect(mocks.processOrderOutboxMessage).toHaveBeenCalledOnce();
    expect(input.message.ack).toHaveBeenCalledOnce();
  });

  it('limita o paralelismo entre pedidos independentes', async () => {
    const ids = [1, 2, 3, 4].map((suffix) => `00000000-0000-4000-8000-00000000000${suffix}`);
    const db = database();
    db.orderOutboxEvent.findMany.mockResolvedValue(
      ids.map((id, index) => ({
        id,
        orderId: `00000000-0000-4000-8000-00000000001${index}`,
        aggregateVersion: 1,
      })),
    );
    mocks.createDatabaseClient.mockReturnValue(db);
    let active = 0;
    let maximumActive = 0;
    mocks.processOrderOutboxMessage.mockImplementation(async (_db, _publisher, body) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return { action: 'ack', eventId: body.eventId };
    });

    await worker.queue(
      {
        messages: ids.map((id, index) => queueMessage(`message-${index}`, id)),
        retryAll: vi.fn(),
      } as never,
      environment() as never,
    );

    expect(maximumActive).toBe(3);
  });

  it('roteia eventos operacionais pela mesma fila sem projetar Web Push de pedido', async () => {
    const db = database();
    db.orderOutboxEvent.findMany.mockResolvedValue([]);
    db.operationalOutboxEvent.findMany.mockResolvedValue([
      {
        id: eventId,
        aggregateType: 'DINING_SESSION',
        aggregateId: orderId,
        aggregateVersion: 2,
      },
    ]);
    mocks.createDatabaseClient.mockReturnValue(db);
    mocks.processOperationalOutboxMessage.mockResolvedValue({ action: 'ack', eventId });
    const input = batch();
    input.message.body = { eventId, schemaVersion: 1, stream: 'OPERATIONAL' } as never;

    await worker.queue(input as never, environment() as never);

    expect(mocks.processOperationalOutboxMessage).toHaveBeenCalledOnce();
    expect(mocks.processOrderOutboxMessage).not.toHaveBeenCalled();
    expect(mocks.projectWebPushDispatch).not.toHaveBeenCalled();
    expect(input.message.ack).toHaveBeenCalledOnce();
  });

  it('reutiliza a consulta do token público para eventos do mesmo pedido no lote', async () => {
    const db = database();
    mocks.createDatabaseClient.mockReturnValue(db);
    mocks.processOrderOutboxMessage.mockResolvedValue({ action: 'ack', eventId });

    await worker.queue(batch() as never, environment() as never);
    const config = mocks.createOrderEventPublisher.mock.calls[0]?.[0] as {
      resolvePublicToken(orderId: string): Promise<string | null>;
    };
    await Promise.all([config.resolvePublicToken(orderId), config.resolvePublicToken(orderId)]);

    expect(db.order.findUnique).toHaveBeenCalledOnce();
  });

  it('executa uma retenção pequena somente na janela horária prevista', async () => {
    const env = environment();
    env.ORDER_OUTBOX_RETENTION_ENABLED = 'true';

    await worker.scheduled({ scheduledTime: Date.UTC(2026, 6, 31, 9, 17) } as never, env as never);

    expect(mocks.purgeProcessedOrderOutboxEvents).toHaveBeenCalledWith(expect.anything(), {
      retentionDays: 30,
    });
    expect(mocks.disconnect).toHaveBeenCalledOnce();
  });

  it('expira o cache e remove conversas antigas sem apagar os votos', async () => {
    const db = {
      ...database(),
      aiCachedAnswer: { deleteMany: vi.fn() },
      aiFeedback: { updateMany: vi.fn() },
    };
    mocks.createDatabaseClient.mockReturnValue(db);
    const scheduledTime = Date.UTC(2026, 6, 31, 9, 47);
    await worker.scheduled({ scheduledTime } as never, environment() as never);
    expect(db.aiCachedAnswer.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: new Date(scheduledTime) } },
      limit: 5000,
    });
    expect(db.aiFeedback.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          createdAt: { lt: new Date(Date.UTC(2026, 6, 1, 9, 47)) },
        }),
        data: { userId: null, question: '', answer: '' },
      }),
    );
  });

  it('fora da retenção executa lembretes de fidelidade e o ciclo temporal do SLA', async () => {
    const env = environment();
    env.ORDER_OUTBOX_RETENTION_ENABLED = 'true';

    await worker.scheduled({ scheduledTime: Date.UTC(2026, 6, 31, 9, 18) } as never, env as never);

    expect(mocks.createDatabaseClient).toHaveBeenCalledOnce();
    expect(mocks.purgeProcessedOrderOutboxEvents).not.toHaveBeenCalled();
    expect(mocks.queueExpiringLoyaltyNotifications).toHaveBeenCalledOnce();
    expect(mocks.resolveInactiveOrderOperationalSlaAlerts).toHaveBeenCalledOnce();
    expect(mocks.reconcileOrderOperationalSlaAlerts).toHaveBeenCalledOnce();
  });

  it('roda a cobrança das lojas a cada 10 minutos e um erro nela não para o resto', async () => {
    mocks.runStoreBillingCycle.mockRejectedValue(new Error('falhou'));
    const run = (minute: number) =>
      worker.scheduled(
        { scheduledTime: Date.UTC(2026, 6, 31, 9, minute) } as never,
        environment() as never,
      );
    await run(17);
    expect(mocks.runStoreBillingCycle).not.toHaveBeenCalled();
    await run(18);
    expect(mocks.runStoreBillingCycle).toHaveBeenCalledOnce();
    expect(mocks.reconcileOrderOperationalSlaAlerts).toHaveBeenCalled();
    expect(mocks.disconnect).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['true', 1, 0],
    ['false', 0, 1],
  ])('central %s: um só caminho avisa no celular', async (enabled, center, old) => {
    mocks.readWebPushSenderConfig.mockReturnValue({ publicKey: 'a' });
    mocks.notifyStoresAboutStoppedPrinting.mockResolvedValue({ notified: 0 });
    const env = {
      ...environment(),
      MERCHANT_WEB_PUSH_ENABLED: 'true',
      STORE_NOTIFICATIONS_ENABLED: enabled,
    };
    await worker.scheduled({ scheduledTime: Date.UTC(2026, 6, 31, 9, 17) } as never, env as never);
    expect(mocks.runNotificationPushes).toHaveBeenCalledTimes(center);
    expect(mocks.processPendingOrderOperationalSlaDeliveries).toHaveBeenCalledTimes(old);
    expect(mocks.notifyStoresAboutStoppedPrinting).toHaveBeenCalledTimes(old);
    // O primeiro aviso do pedido continua pela fila dos pedidos.
    expect(mocks.processPendingStoreWebPushDeliveries).toHaveBeenCalled();
  });

  it('a prévia do Super Admin vai só ao aparelho enviado, sem tocar no banco', async () => {
    const env = { ...environment(), MERCHANT_WEB_PUSH_ENABLED: 'true' };
    const post = (body: unknown) =>
      worker.fetch(
        new Request('https://order-events.internal/internal/announcement-push/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }) as never,
        env as never,
        {} as never,
      );
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/aparelho',
      expirationTime: null,
      keys: {
        p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64)]).toString('base64url'),
        auth: Buffer.alloc(16).toString('base64url'),
      },
    };
    const input = { origin: 'https://painel.test', subscription, title: 'Teste: Oi', body: 'Olá' };
    mocks.readWebPushSenderConfig.mockReturnValue({ publicKey: 'a' });
    expect((await post(input)).status).toBe(200);
    expect(mocks.sendWebPushNotification).toHaveBeenCalledOnce();
    expect(mocks.sendWebPushNotification.mock.calls[0]![1]).toMatchObject({
      endpoint: subscription.endpoint,
      payload: { notification: { title: 'Teste: Oi', body: 'Olá' } },
    });
    expect((await post({ ...input, title: '' })).status).toBe(400);
    mocks.sendWebPushNotification.mockRejectedValueOnce(new Error('x'));
    expect((await post(input)).status).toBe(422);
    expect(mocks.createDatabaseClient).not.toHaveBeenCalled();
  });
});
