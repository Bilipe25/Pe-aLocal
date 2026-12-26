import { finalizeDue } from '../../src/server/services/courier-completion';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';

import {
  outboxQueueMessageSchema,
  type OutboxQueueMessage,
} from '../../src/domain/operational-events';
import type { OrderOutboxQueueMessage } from '../../src/domain/orders/order-events';
import { orderOutboxQueueMessageSchema } from '../../src/domain/orders/order-events';
import {
  createOperationalEventPublisher,
  createOrderEventPublisher,
} from '../../src/lib/pusher/order-event-publisher';
import { createNotificationsSignal } from '../../src/lib/pusher/notifications-signal';
import { buildMerchantTestNotification } from '../../src/lib/web-push/merchant-notification';
import { createDatabaseClient } from '../../src/server/database/factory';
import { withDatabaseClient } from '../../src/server/database/client';
import {
  processOrderOutboxMessage,
  relayPendingOrderOutboxEvents,
} from '../../src/server/services/order-outbox-processor';
import { purgeProcessedOrderOutboxEvents } from '../../src/server/services/order-outbox-retention';
import {
  purgeResolvedOrderOperationalSlaAlerts,
  reconcileOrderOperationalSlaAlerts,
  resolveInactiveOrderOperationalSlaAlerts,
} from '../../src/server/services/order-operational-sla-alert.service';
import { processPendingOrderOperationalSlaDeliveries } from '../../src/server/services/order-operational-sla-delivery.service';
import {
  projectStoreWebPushDispatch,
  reconcileStoreWebPushDispatches,
} from '../../src/server/services/store-web-push-dispatch.service';
import {
  processPendingStoreWebPushDeliveries,
  processStoreWebPushDeliveriesForEvent,
  sendStoreStaffPushTest,
} from '../../src/server/services/store-web-push-delivery.service';
import {
  projectWebPushDispatch,
  reconcileWebPushDispatches,
} from '../../src/server/services/web-push-dispatch.service';
import {
  processPendingWebPushDeliveries,
  processWebPushDeliveriesForEvent,
} from '../../src/server/services/web-push-delivery.service';
import {
  readWebPushSenderConfig,
  sendWebPushNotification,
  webPushFailure,
} from '../../src/server/services/web-push-sender';
import { revokeExpiredWebPushSubscriptions } from '../../src/server/services/web-push-revocation.service';
import { notifyStaffAboutDiningRequest } from '../../src/server/services/dining-request-push.service';
import { notifyStoresAboutPaymentAlerts } from '../../src/server/services/payment-alert-push.service';
import { notifyStoresAboutStoppedPrinting } from '../../src/server/services/printing-stopped-push.service';
import {
  reconcilePendingMercadoPagoPayments,
  reconcileRecentMercadoPagoOrders,
} from '../../src/server/services/mercado-pago-payment.service';
import { maintainMercadoPagoConnections } from '../../src/server/services/mercado-pago-connection.service';
import {
  processMercadoPagoWebhookById,
  processPendingMercadoPagoWebhooks,
} from '../../src/server/services/mercado-pago-webhook.service';
import {
  purgeProcessedOperationalOutboxEvents,
  processOperationalOutboxMessage,
  relayPendingOperationalOutboxEvents,
} from '../../src/server/services/operational-outbox.service';
import { webPushSubscriptionInputSchema } from '../../src/schemas/web-push';
import { runStoreBillingCycle } from '../../src/server/services/store-billing-cycle.service';
import { runNotificationPushes } from '../../src/server/services/store-notification-push.service';
import { runStoreNotificationSweep } from '../../src/server/services/store-notification-sweep.service';
import { queueExpiringLoyaltyNotifications } from '../../src/server/services/loyalty.service';

const CONSUMER_GROUP_CONCURRENCY = 3;
const RETENTION_UTC_MINUTE = 17;
/** Cobrança das lojas: a cada 10 minutos, fora dos minutos já ocupados. */
const STORE_BILLING_MINUTE = 8;

interface OrderEventsEnv {
  APP_ENV: string;
  HYPERDRIVE: Hyperdrive;
  HYPERDRIVE_FRESH: Hyperdrive;
  ORDER_OUTBOX_QUEUE: Queue<OutboxQueueMessage>;
  ORDER_OUTBOX_DLQ: Queue<OutboxQueueMessage>;
  PUSHER_APP_ID: string;
  PUSHER_KEY: string;
  PUSHER_SECRET: string;
  PUSHER_CLUSTER: string;
  PUSHER_LEGACY_PUBLIC_CHANNELS?: string;
  ORDER_OUTBOX_RELAY_ENABLED?: string;
  ORDER_OUTBOX_RETENTION_ENABLED?: string;
  ORDER_OUTBOX_RETENTION_DAYS?: string;
  STORE_NOTIFICATIONS_ENABLED?: string;
  WEB_PUSH_ENABLED?: string;
  MERCHANT_WEB_PUSH_ENABLED?: string;
  MERCADO_PAGO_RECONCILIATION_ENABLED?: string;
  MERCADO_PAGO_ENABLED?: string;
  MERCADO_PAGO_CLIENT_ID?: string;
  MERCADO_PAGO_CLIENT_SECRET?: string;
  MERCADO_PAGO_REDIRECT_URI?: string;
  MERCADO_PAGO_WEBHOOK_SECRET?: string;
  MERCADO_PAGO_CREDENTIAL_ENCRYPTION_KEY?: string;
  MERCADO_PAGO_TEST_APPLICATION_ID?: string;
  MERCADO_PAGO_TEST_ACCESS_TOKEN?: string;
  WEB_PUSH_VAPID_PUBLIC_KEY?: string;
  WEB_PUSH_VAPID_PRIVATE_KEY?: string;
  WEB_PUSH_VAPID_SUBJECT?: string;
}

function configureMercadoPagoRuntime(env: OrderEventsEnv) {
  Object.assign(process.env, {
    APP_ENV: env.APP_ENV,
    DATABASE_URL: env.HYPERDRIVE_FRESH.connectionString,
    MERCADO_PAGO_ENABLED: env.MERCADO_PAGO_ENABLED,
    MERCADO_PAGO_CLIENT_ID: env.MERCADO_PAGO_CLIENT_ID,
    MERCADO_PAGO_CLIENT_SECRET: env.MERCADO_PAGO_CLIENT_SECRET,
    MERCADO_PAGO_REDIRECT_URI: env.MERCADO_PAGO_REDIRECT_URI,
    MERCADO_PAGO_WEBHOOK_SECRET: env.MERCADO_PAGO_WEBHOOK_SECRET,
    MERCADO_PAGO_CREDENTIAL_ENCRYPTION_KEY: env.MERCADO_PAGO_CREDENTIAL_ENCRYPTION_KEY,
    MERCADO_PAGO_TEST_APPLICATION_ID: env.MERCADO_PAGO_TEST_APPLICATION_ID,
    MERCADO_PAGO_TEST_ACCESS_TOKEN: env.MERCADO_PAGO_TEST_ACCESS_TOKEN,
  });
}

/** Os serviços compartilhados com o site leem a chave do ambiente. */
function configureStoreNotifications(env: OrderEventsEnv) {
  Object.assign(process.env, {
    STORE_NOTIFICATIONS_ENABLED: env.STORE_NOTIFICATIONS_ENABLED ?? 'false',
  });
}

function database(env: OrderEventsEnv) {
  return createDatabaseClient(env.HYPERDRIVE_FRESH.connectionString);
}

function publisher(env: OrderEventsEnv, db: PrismaClient) {
  if (!env.PUSHER_APP_ID || !env.PUSHER_KEY || !env.PUSHER_SECRET || !env.PUSHER_CLUSTER) {
    throw new Error('Pusher credentials are required by the order events worker.');
  }
  const publicTokenByOrder = new Map<string, Promise<string | null>>();
  return createOrderEventPublisher({
    appId: env.PUSHER_APP_ID,
    key: env.PUSHER_KEY,
    secret: env.PUSHER_SECRET,
    cluster: env.PUSHER_CLUSTER,
    includeLegacyPublicChannel: env.PUSHER_LEGACY_PUBLIC_CHANNELS === 'true',
    resolvePublicToken: async (orderId) => {
      let pending = publicTokenByOrder.get(orderId);
      if (!pending) {
        pending = db.order
          .findUnique({
            where: { id: orderId },
            select: { publicToken: true },
          })
          .then((order) => order?.publicToken ?? null);
        publicTokenByOrder.set(orderId, pending);
      }
      return pending;
    },
  });
}

function operationalPublisher(env: OrderEventsEnv) {
  return createOperationalEventPublisher({
    appId: env.PUSHER_APP_ID,
    key: env.PUSHER_KEY,
    secret: env.PUSHER_SECRET,
    cluster: env.PUSHER_CLUSTER,
    includeLegacyPublicChannel: env.PUSHER_LEGACY_PUBLIC_CHANNELS === 'true',
  });
}

type OrderQueueMessage = Message<OutboxQueueMessage>;

async function groupMessagesByAggregate(db: PrismaClient, messages: readonly OrderQueueMessage[]) {
  const parsed = messages.map((message, index) => ({
    message,
    index,
    body: outboxQueueMessageSchema.safeParse(message.body),
  }));
  const orderEventIds = [
    ...new Set(
      parsed.flatMap(({ body }) =>
        body.success && body.data.stream !== 'OPERATIONAL' ? [body.data.eventId] : [],
      ),
    ),
  ];
  const operationalEventIds = [
    ...new Set(
      parsed.flatMap(({ body }) =>
        body.success && body.data.stream === 'OPERATIONAL' ? [body.data.eventId] : [],
      ),
    ),
  ];
  const orderMetadata = orderEventIds.length
    ? await db.orderOutboxEvent.findMany({
        where: { id: { in: orderEventIds } },
        select: { id: true, orderId: true, aggregateVersion: true },
      })
    : [];
  const operationalMetadata = operationalEventIds.length
    ? await db.operationalOutboxEvent.findMany({
        where: { id: { in: operationalEventIds } },
        select: { id: true, aggregateType: true, aggregateId: true, aggregateVersion: true },
      })
    : [];
  const byEventId = new Map([
    ...orderMetadata.map(
      (event) =>
        [
          event.id,
          { aggregateKey: `order:${event.orderId}`, aggregateVersion: event.aggregateVersion },
        ] as const,
    ),
    ...operationalMetadata.map(
      (event) =>
        [
          event.id,
          {
            aggregateKey: `${event.aggregateType}:${event.aggregateId}`,
            aggregateVersion: event.aggregateVersion,
          },
        ] as const,
    ),
  ]);
  const groups = new Map<
    string,
    Array<{ message: OrderQueueMessage; aggregateVersion: number; index: number }>
  >();

  for (const item of parsed) {
    const event = item.body.success ? byEventId.get(item.body.data.eventId) : undefined;
    const key = event?.aggregateKey ?? `message:${item.index}`;
    const group = groups.get(key) ?? [];
    group.push({
      message: item.message,
      aggregateVersion: event?.aggregateVersion ?? Number.MAX_SAFE_INTEGER,
      index: item.index,
    });
    groups.set(key, group);
  }

  return [...groups.values()].map((group) =>
    group.sort(
      (left, right) => left.aggregateVersion - right.aggregateVersion || left.index - right.index,
    ),
  );
}

async function runWithBoundedConcurrency(
  groups: Awaited<ReturnType<typeof groupMessagesByAggregate>>,
  operation: (group: (typeof groups)[number]) => Promise<void>,
) {
  let next = 0;
  const workerCount = Math.min(CONSUMER_GROUP_CONCURRENCY, groups.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (next < groups.length) {
        const group = groups[next];
        next += 1;
        if (group) await operation(group);
      }
    }),
  );
}

function retryRemainder(
  group: Awaited<ReturnType<typeof groupMessagesByAggregate>>[number],
  fromIndex: number,
  delaySeconds: number,
) {
  for (let index = fromIndex; index < group.length; index += 1) {
    group[index]?.message.retry({ delaySeconds });
  }
}

function retentionDays(env: OrderEventsEnv) {
  const parsed = Number(env.ORDER_OUTBOX_RETENTION_DAYS ?? '30');
  return Number.isSafeInteger(parsed) && parsed >= 7 && parsed <= 3650 ? parsed : 30;
}

export function shouldRunOrderOutboxRetention(scheduledTime: number) {
  const scheduledAt = new Date(scheduledTime);
  return scheduledAt.getUTCMinutes() === RETENTION_UTC_MINUTE;
}

export function shouldRunStoreBilling(scheduledTime: number) {
  return new Date(scheduledTime).getUTCMinutes() % 10 === STORE_BILLING_MINUTE;
}

async function disconnect(db: PrismaClient) {
  try {
    await db.$disconnect();
  } catch (error) {
    console.error('[ORDER_OUTBOX_DATABASE_DISCONNECT_FAILED]', {
      error: error instanceof Error ? error.message : 'unknown',
    });
  }
}

async function processFastWebPush(
  db: PrismaClient,
  config: ReturnType<typeof readWebPushSenderConfig>,
  rawMessage: unknown,
) {
  if (!config) return;
  const parsed = orderOutboxQueueMessageSchema.safeParse(rawMessage);
  if (!parsed.success) return;
  const eventId = parsed.data.eventId;
  try {
    await projectWebPushDispatch(db, eventId);
    const delivery = await processWebPushDeliveriesForEvent(db, config, eventId);
    console.info('[WEB_PUSH_FAST_CYCLE_COMPLETED]', { eventId, ...delivery });
  } catch (error) {
    console.error('[WEB_PUSH_FAST_CYCLE_FAILED]', {
      eventId,
      error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
    });
  }
}

async function processFastStoreWebPush(
  db: PrismaClient,
  config: ReturnType<typeof readWebPushSenderConfig>,
  rawMessage: unknown,
) {
  if (!config) return;
  const parsed = orderOutboxQueueMessageSchema.safeParse(rawMessage);
  if (!parsed.success) return;
  const eventId = parsed.data.eventId;
  try {
    await projectStoreWebPushDispatch(db, eventId);
    const delivery = await processStoreWebPushDeliveriesForEvent(db, config, eventId);
    console.info('[MERCHANT_WEB_PUSH_FAST_CYCLE_COMPLETED]', { eventId, ...delivery });
  } catch (error) {
    console.error('[MERCHANT_WEB_PUSH_FAST_CYCLE_FAILED]', {
      eventId,
      error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
    });
  }
}

const announcementTestSchema = z.object({
  origin: z.url({ protocol: /^https$/ }),
  subscription: webPushSubscriptionInputSchema,
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(300),
});

/** Prévia do Super Admin: vai só ao aparelho que pediu, e nada dele fica guardado. */
async function announcementTest(request: Request, env: OrderEventsEnv) {
  const config = readWebPushSenderConfig(env, env.MERCHANT_WEB_PUSH_ENABLED === 'true');
  if (!config) return Response.json({ sent: false }, { status: 503 });
  const input = announcementTestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ sent: false }, { status: 400 });
  const { origin, subscription, title, body } = input.data;
  const { payload, topic } = buildMerchantTestNotification(origin, { title, body });
  try {
    await sendWebPushNotification(config, {
      endpoint: subscription.endpoint,
      ...subscription.keys,
      payload,
      topic,
      ttlSeconds: 60,
    });
    return Response.json({ sent: true });
  } catch (error) {
    console.warn('[ANNOUNCEMENT_TEST_PUSH_FAILED]', { reason: webPushFailure(error).message });
    return Response.json({ sent: false }, { status: 422 });
  }
}

export default {
  async queue(batch: MessageBatch<OutboxQueueMessage>, env: OrderEventsEnv) {
    configureStoreNotifications(env);
    const db = database(env);
    const startedAt = Date.now();
    try {
      const eventPublisher = publisher(env, db);
      const operationalEventPublisher = operationalPublisher(env);
      const webPushConfig = env.WEB_PUSH_ENABLED === 'true' ? readWebPushSenderConfig(env) : null;
      const merchantWebPushConfig = readWebPushSenderConfig(
        env,
        env.MERCHANT_WEB_PUSH_ENABLED === 'true',
      );
      if (env.WEB_PUSH_ENABLED === 'true' && !webPushConfig) {
        console.error('[WEB_PUSH_CONFIGURATION_MISSING]');
      }
      if (env.MERCHANT_WEB_PUSH_ENABLED === 'true' && !merchantWebPushConfig) {
        console.error('[MERCHANT_WEB_PUSH_CONFIGURATION_MISSING]');
      }
      const groups = await groupMessagesByAggregate(db, batch.messages);
      const outcomes = { acknowledged: 0, retried: 0, deadLettered: 0 };
      await runWithBoundedConcurrency(groups, async (group) => {
        for (let index = 0; index < group.length; index += 1) {
          const item = group[index];
          if (!item) continue;
          const { message } = item;
          try {
            const parsedMessage = outboxQueueMessageSchema.safeParse(message.body);
            const isOperational =
              parsedMessage.success && parsedMessage.data.stream === 'OPERATIONAL';
            if (!isOperational) {
              await processFastStoreWebPush(db, merchantWebPushConfig, message.body);
              await processFastWebPush(db, webPushConfig, message.body);
            } else if (merchantWebPushConfig) {
              await notifyStaffAboutDiningRequest(db, merchantWebPushConfig, message.body).catch(
                (error: unknown) => {
                  // O aviso no celular é complementar: o tempo real segue mesmo se ele falhar.
                  console.error('[DINING_REQUEST_PUSH_CYCLE_FAILED]', {
                    error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
                  });
                },
              );
            }
            const result = isOperational
              ? await processOperationalOutboxMessage(
                  db,
                  operationalEventPublisher,
                  message.body,
                  message.attempts,
                  message.id,
                )
              : await processOrderOutboxMessage(
                  db,
                  eventPublisher,
                  message.body,
                  message.attempts,
                  message.id,
                );
            if (result.action === 'ack') {
              message.ack();
              outcomes.acknowledged += 1;
            } else if (result.action === 'dead-letter') {
              await env.ORDER_OUTBOX_DLQ.send(message.body, { contentType: 'json' });
              message.ack();
              outcomes.deadLettered += 1;
            } else {
              retryRemainder(group, index, result.delaySeconds);
              outcomes.retried += group.length - index;
              break;
            }
          } catch (error) {
            console.error('[ORDER_OUTBOX_CONSUMER_UNHANDLED]', {
              queueMessageId: message.id,
              attempts: message.attempts,
              error: error instanceof Error ? error.message : 'unknown',
            });
            retryRemainder(group, index, 30);
            outcomes.retried += group.length - index;
            break;
          }
        }
      });
      // Pix para conferir e problema na entrega tocam agora, sem esperar o próximo minuto.
      if (env.STORE_NOTIFICATIONS_ENABLED === 'true' && merchantWebPushConfig) {
        await withDatabaseClient(db, () => runNotificationPushes(db, merchantWebPushConfig));
      }
      console.info('[ORDER_OUTBOX_BATCH_COMPLETED]', {
        messages: batch.messages.length,
        aggregates: groups.length,
        durationMs: Date.now() - startedAt,
        ...outcomes,
      });
    } catch (error) {
      console.error('[ORDER_OUTBOX_WORKER_UNAVAILABLE]', {
        error: error instanceof Error ? error.message : 'unknown',
      });
      batch.retryAll({ delaySeconds: 30 });
    } finally {
      await disconnect(db);
    }
  },

  async scheduled(controller: ScheduledController, env: OrderEventsEnv) {
    configureStoreNotifications(env);
    const relayEnabled = env.ORDER_OUTBOX_RELAY_ENABLED === 'true';
    const retentionEnabled =
      env.ORDER_OUTBOX_RETENTION_ENABLED === 'true' &&
      shouldRunOrderOutboxRetention(controller.scheduledTime);
    const webPushEnabled = env.WEB_PUSH_ENABLED === 'true';
    const merchantWebPushEnabled = env.MERCHANT_WEB_PUSH_ENABLED === 'true';
    // Ligada, a central já manda ao celular o que os envios antigos mandariam: dois
    // avisos do mesmo assunto e um que ignora as preferências da pessoa.
    const notificationCenter = env.STORE_NOTIFICATIONS_ENABLED === 'true';
    // Com o Pix automático ligado a varredura é obrigatória: sem ela um Pix
    // vencido ou um aviso perdido deixaria o pedido parado para sempre.
    const mercadoPagoEnabled =
      env.MERCADO_PAGO_RECONCILIATION_ENABLED === 'true' || env.MERCADO_PAGO_ENABLED === 'true';
    const db = database(env);
    try {
      try {
        await finalizeDue(db);
      } catch (e) {
        console.error('[COURIER_FINALIZE]', e instanceof Error ? e.name : 'unknown');
      }
      try {
        const loyalty = await queueExpiringLoyaltyNotifications(db);
        if (loyalty.queued > 0) console.info('[LOYALTY_EXPIRING_EVENTS_QUEUED]', loyalty);
      } catch (error) {
        console.error('[LOYALTY_EXPIRING_EVENTS_FAILED]', {
          error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
        });
      }
      if (mercadoPagoEnabled) {
        configureMercadoPagoRuntime(env);
        try {
          const { webhooks, payments } = await withDatabaseClient(db, async () => ({
            webhooks: await processPendingMercadoPagoWebhooks(20),
            payments: await reconcilePendingMercadoPagoPayments({ limit: 25, concurrency: 3 }),
          }));
          console.info('[MP_RECONCILIATION_CYCLE_COMPLETED]', { webhooks, payments });
          // Tokens a cada 10 minutos: renova os que vencem em 30 dias e tira
          // do ERROR as conexões que falharam por erro passageiro.
          // Conciliação diária: de madrugada no Brasil (06h UTC), em lotes de 100
          // a cada 10 minutos durante uma hora.
          const scheduled = new Date(controller.scheduledTime);
          if (scheduled.getUTCHours() === 6 && scheduled.getUTCMinutes() % 10 === 5) {
            const daily = await withDatabaseClient(db, () =>
              reconcileRecentMercadoPagoOrders({ limit: 100 }),
            );
            if (daily.candidates > 0) console.info('[MP_DAILY_RECONCILIATION_COMPLETED]', daily);
          }
          if (new Date(controller.scheduledTime).getUTCMinutes() % 10 === 0) {
            const connections = await withDatabaseClient(db, () =>
              maintainMercadoPagoConnections({ limit: 10 }),
            );
            if (connections.checked > 0) {
              console.info('[MP_CONNECTION_MAINTENANCE_COMPLETED]', connections);
            }
          }
        } catch (error) {
          console.error('[MP_RECONCILIATION_CYCLE_FAILED]', {
            code: error instanceof Error ? error.name : 'UNKNOWN',
          });
        }
      }
      if (relayEnabled) {
        await relayPendingOrderOutboxEvents(
          db,
          env.ORDER_OUTBOX_QUEUE as Queue<OrderOutboxQueueMessage>,
          env.ORDER_OUTBOX_DLQ as Queue<OrderOutboxQueueMessage>,
        );
        await relayPendingOperationalOutboxEvents(db, env.ORDER_OUTBOX_QUEUE);
      }
      try {
        const result = await resolveInactiveOrderOperationalSlaAlerts(db);
        if (result.resolved > 0) console.info('[OPERATIONAL_SLA_RESOLUTION_COMPLETED]', result);
      } catch (error) {
        console.error('[OPERATIONAL_SLA_RESOLUTION_FAILED]', {
          error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
        });
      }
      try {
        const result = await reconcileOrderOperationalSlaAlerts(db);
        console.info('[OPERATIONAL_SLA_DETECTION_COMPLETED]', result);
      } catch (error) {
        console.error('[OPERATIONAL_SLA_DETECTION_FAILED]', {
          error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
        });
      }
      if (retentionEnabled) {
        try {
          const retentionStartedAt = Date.now();
          const result = await purgeProcessedOrderOutboxEvents(db, {
            retentionDays: retentionDays(env),
          });
          console.info('[ORDER_OUTBOX_RETENTION_COMPLETED]', {
            deleted: result.deleted,
            retentionDays: result.retentionDays,
            durationMs: Date.now() - retentionStartedAt,
          });
          const operational = await purgeProcessedOperationalOutboxEvents(db, {
            retentionDays: retentionDays(env),
          });
          console.info('[OPERATIONAL_OUTBOX_RETENTION_COMPLETED]', {
            deleted: operational.deleted,
            retentionDays: operational.retentionDays,
          });
        } catch (error) {
          console.error('[ORDER_OUTBOX_RETENTION_FAILED]', {
            error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
          });
        }
        try {
          const result = await purgeResolvedOrderOperationalSlaAlerts(db, retentionDays(env));
          console.info('[OPERATIONAL_SLA_RETENTION_COMPLETED]', result);
        } catch (error) {
          console.error('[OPERATIONAL_SLA_RETENTION_FAILED]', {
            error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
          });
        }
      }
      if (webPushEnabled) {
        const config = readWebPushSenderConfig(env);
        if (!config) {
          console.error('[WEB_PUSH_CONFIGURATION_MISSING]');
        } else {
          try {
            const projection = await reconcileWebPushDispatches(db);
            const delivery = await processPendingWebPushDeliveries(db, config);
            console.info('[WEB_PUSH_CYCLE_COMPLETED]', { ...projection, ...delivery });
          } catch (error) {
            console.error('[WEB_PUSH_CYCLE_FAILED]', {
              error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
            });
          }
        }
      }
      if (merchantWebPushEnabled) {
        const config = readWebPushSenderConfig(env, true);
        if (!config) {
          console.error('[MERCHANT_WEB_PUSH_CONFIGURATION_MISSING]');
        } else {
          try {
            const projection = await reconcileStoreWebPushDispatches(db);
            const delivery = await processPendingStoreWebPushDeliveries(db, config);
            console.info('[MERCHANT_WEB_PUSH_CYCLE_COMPLETED]', {
              ...projection,
              ...delivery,
            });
            if (!notificationCenter) {
              const paymentAlerts = await notifyStoresAboutPaymentAlerts(db, config);
              if (paymentAlerts.notified > 0) {
                console.info('[PAYMENT_ALERT_PUSH_COMPLETED]', paymentAlerts);
              }
            }
          } catch (error) {
            console.error('[MERCHANT_WEB_PUSH_CYCLE_FAILED]', {
              error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
            });
          }
          if (!notificationCenter) {
            try {
              const printing = await notifyStoresAboutStoppedPrinting(db, config);
              if (printing.notified > 0) {
                console.info('[PRINTING_STOPPED_PUSH_COMPLETED]', printing);
              }
            } catch (error) {
              console.error('[PRINTING_STOPPED_PUSH_FAILED]', {
                error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
              });
            }
            try {
              const slaDelivery = await processPendingOrderOperationalSlaDeliveries(db, config);
              console.info('[OPERATIONAL_SLA_PUSH_CYCLE_COMPLETED]', slaDelivery);
            } catch (error) {
              console.error('[OPERATIONAL_SLA_PUSH_CYCLE_FAILED]', {
                error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
              });
            }
          }
        }
      }
      if (shouldRunStoreBilling(controller.scheduledTime)) {
        try {
          const result = await withDatabaseClient(db, () =>
            runStoreBillingCycle(readWebPushSenderConfig(env, merchantWebPushEnabled)),
          );
          if (result.created + result.failed + result.notified > 0) {
            console.info('[STORE_BILLING_CYCLE_COMPLETED]', result);
          }
        } catch (error) {
          console.error('[STORE_BILLING_CYCLE_FAILED]', {
            error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
          });
        }
      }
      // Por último: já enxerga o que os passos acima mudaram.
      if (notificationCenter) {
        try {
          const signal = createNotificationsSignal({
            appId: env.PUSHER_APP_ID,
            key: env.PUSHER_KEY,
            secret: env.PUSHER_SECRET,
            cluster: env.PUSHER_CLUSTER,
          });
          const result = await withDatabaseClient(db, () =>
            runStoreNotificationSweep(db, signal, new Date(controller.scheduledTime)),
          );
          if (result.changedStores > 0) console.info('[STORE_NOTIFICATION_SWEEP]', result);
        } catch (error) {
          console.error('[STORE_NOTIFICATION_SWEEP_FAILED]', {
            error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
          });
        }
      }
      if (notificationCenter && merchantWebPushEnabled) {
        const config = readWebPushSenderConfig(env, true);
        if (config) await withDatabaseClient(db, () => runNotificationPushes(db, config));
      }
      // Fora do caminho do chat. Preserva as contagens sem guardar conversas antigas.
      if (new Date(controller.scheduledTime).getUTCMinutes() === 47) {
        try {
          await db.aiCachedAnswer.deleteMany({
            where: { expiresAt: { lt: new Date(controller.scheduledTime) } },
            limit: 5000,
          });
          await db.aiFeedback.updateMany({
            where: {
              createdAt: { lt: new Date(controller.scheduledTime - 30 * 86400000) },
              OR: [{ userId: { not: null } }, { question: { not: '' } }, { answer: { not: '' } }],
            },
            data: { userId: null, question: '', answer: '' },
            limit: 1000,
          });
        } catch {
          console.error('[AI_RETENTION_FAILED]');
        }
      }
      if (webPushEnabled || merchantWebPushEnabled) {
        const expired = await revokeExpiredWebPushSubscriptions(db);
        if (expired.revoked > 0) console.info('[WEB_PUSH_EXPIRED_REVOKED]', expired);
      }
    } finally {
      await disconnect(db);
    }
  },

  async fetch(request: Request, env: OrderEventsEnv, context: ExecutionContext) {
    const pathname = new URL(request.url).pathname;
    if (request.method !== 'POST') {
      return new Response('Not found', { status: 404 });
    }
    if (pathname === '/internal/mercado-pago/webhook') {
      const body = (await request.json().catch(() => null)) as { eventId?: unknown } | null;
      const eventId = typeof body?.eventId === 'string' ? body.eventId : '';
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)
      ) {
        return Response.json({ error: 'invalid_request' }, { status: 400 });
      }
      configureMercadoPagoRuntime(env);
      const db = database(env);
      context.waitUntil(
        withDatabaseClient(db, () => processMercadoPagoWebhookById(eventId))
          .then((result) => console.info('[MP_WEBHOOK_WAKE_COMPLETED]', { eventId, ...result }))
          .catch((error) =>
            console.error('[MP_WEBHOOK_WAKE_FAILED]', {
              eventId,
              code: error instanceof Error ? error.name : 'UNKNOWN',
            }),
          )
          .finally(() => disconnect(db)),
      );
      return Response.json({ accepted: true }, { status: 202 });
    }
    if (pathname === '/internal/announcement-push/test') return announcementTest(request, env);
    if (pathname !== '/internal/merchant-push/test') {
      return new Response('Not found', { status: 404 });
    }
    if (env.MERCHANT_WEB_PUSH_ENABLED !== 'true') {
      return Response.json({ sent: false, reason: 'disabled' }, { status: 503 });
    }
    const contentLength = Number(request.headers.get('content-length') ?? '0');
    if (contentLength > 1_024) return Response.json({ error: 'invalid_request' }, { status: 413 });
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 1_024) {
      return Response.json({ error: 'invalid_request' }, { status: 413 });
    }
    const body = (() => {
      try {
        return JSON.parse(rawBody) as unknown;
      } catch {
        return null;
      }
    })();
    const associationId =
      body && typeof body === 'object' && 'associationId' in body ? String(body.associationId) : '';
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        associationId,
      )
    ) {
      return Response.json({ error: 'invalid_request' }, { status: 400 });
    }
    const config = readWebPushSenderConfig(env, true);
    if (!config) return Response.json({ sent: false, reason: 'configuration' }, { status: 503 });
    const db = database(env);
    try {
      const result = await sendStoreStaffPushTest(db, config, associationId);
      return Response.json(result, { status: result.sent ? 200 : 422 });
    } finally {
      await disconnect(db);
    }
  },
} satisfies ExportedHandler<OrderEventsEnv, OutboxQueueMessage>;
