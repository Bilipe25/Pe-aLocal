import 'server-only';

import type { Prisma, PrismaClient } from '@prisma/client';

import { NOTICE_HOURS } from '@/domain/billing/billing-notices';
import { BILLING_TIME_ZONE } from '@/domain/billing/invoice-dates';
import { isNotificationKind, visibleNotificationKinds } from '@/domain/notifications/kinds';
import {
  isPushHeld,
  nextPushAt,
  PUSH_RECENT_MS,
  pushRule,
  pushText,
  wantsPush,
} from '@/domain/notifications/push';
import { storeLocalDateTime } from '@/features/stores/availability';
import { buildMerchantStoreNotification } from '@/lib/web-push/merchant-notification';
import { memberTenantAccess } from '@/server/permissions';
import { getPushPreferences } from '@/server/services/notification-preferences.service';
import { getEffectiveStoreAvailabilityForTenant } from '@/server/services/store-availability.service';
import { isStoreStaffPushAssociationAuthorized } from '@/server/services/store-staff-push-access';
import {
  getWebPushRetryDelaySeconds,
  WEB_PUSH_DELIVERY_LEASE_MS,
  WEB_PUSH_MAX_DELIVERY_ATTEMPTS,
  WEB_PUSH_MAX_RETRY_DELAY_SECONDS,
} from '@/server/services/web-push-delivery-policy';
import { revokeWebPushSubscription } from '@/server/services/web-push-revocation.service';
import {
  sendWebPushNotification,
  webPushFailure,
  type WebPushSenderConfig,
} from '@/server/services/web-push-sender';

// =============================================================================
// Avisos da central no celular
// =============================================================================
//
// Roda só na tarefa de fundo, nunca no caminho do pedido: primeiro cada aviso vencido
// vira uma entrega por aparelho, depois cada entrega é enviada e tentada de novo
// sozinha. O sininho não depende de nada daqui.

const QUEUE_LIMIT = 200;
const SEND_LIMIT = 200;
const SENDS_AT_ONCE = 5;
/** De quanto em quanto tempo um aviso segurado confere se a loja abriu. */
const HOLD_MS = 10 * 60_000;

const associationInclude = {
  membership: { include: { tenant: true, user: true } },
  store: true,
  subscription: true,
} satisfies Prisma.StoreStaffPushSubscriptionInclude;

type Association = Prisma.StoreStaffPushSubscriptionGetPayload<{
  include: typeof associationInclude;
}>;

function announcementType(data: Prisma.JsonValue) {
  return data && typeof data === 'object' && !Array.isArray(data) ? data.type : undefined;
}

async function openedOrders(db: PrismaClient, orderIds: string[]) {
  if (orderIds.length === 0) return new Set<string>();
  const rows = await db.orderOpening.findMany({
    where: { orderId: { in: orderIds } },
    select: { orderId: true },
  });
  return new Set(rows.map((row) => row.orderId));
}

/** Uma entrega por aparelho que pode ver o aviso. Preferências contam só na hora de enviar. */
export async function queueNotificationPushes(db: PrismaClient, now: Date) {
  const notices = await db.storeNotification.findMany({
    where: { pushDueAt: { lte: now } },
    orderBy: { pushDueAt: 'asc' },
    take: QUEUE_LIMIT,
    select: {
      id: true,
      tenantId: true,
      storeId: true,
      kind: true,
      refId: true,
      occurredAt: true,
      resolvedAt: true,
      pushDueAt: true,
      pushRound: true,
      updatedAt: true,
    },
  });
  if (notices.length === 0) return 0;
  const opened = await openedOrders(
    db,
    notices.flatMap((row) => (row.kind === 'NEW_ORDER' && row.refId ? [row.refId] : [])),
  );
  const associations = await db.storeStaffPushSubscription.findMany({
    where: { storeId: { in: [...new Set(notices.map((row) => row.storeId))] }, disabledAt: null },
    include: associationInclude,
  });

  let queued = 0;
  for (const notice of notices) {
    const { kind } = notice;
    const rule = isNotificationKind(kind) ? pushRule(kind) : null;
    const over =
      !rule ||
      !isNotificationKind(kind) ||
      notice.resolvedAt !== null ||
      // A tarefa ficou parada ou o push acabou de ser ligado: a hora já passou.
      now.getTime() - notice.pushDueAt!.getTime() > PUSH_RECENT_MS ||
      (kind === 'NEW_ORDER' && opened.has(notice.refId ?? ''));
    const round = notice.pushRound + 1;
    const devices = over
      ? []
      : associations.filter(
          (row) =>
            row.storeId === notice.storeId &&
            isStoreStaffPushAssociationAuthorized(row, now) &&
            visibleNotificationKinds(memberTenantAccess(row.membership)).includes(kind),
        );
    queued += await db.$transaction(async (tx) => {
      // Duas execuções juntas: só uma leva este envio.
      const claimed = await tx.storeNotification.updateMany({
        where: { id: notice.id, pushRound: notice.pushRound, pushDueAt: notice.pushDueAt },
        data: {
          pushRound: over ? notice.pushRound : round,
          pushDueAt: over ? null : nextPushAt(kind, notice.occurredAt, round),
          // Tocar no celular não é novidade no aviso: "marcar lidas" usa esta data.
          updatedAt: notice.updatedAt,
        },
      });
      if (claimed.count === 0 || devices.length === 0) return 0;
      const created = await tx.storeNotificationDelivery.createMany({
        data: devices.map((row) => ({
          notificationId: notice.id,
          associationId: row.id,
          round,
          availableAt: now,
          expiresAt: new Date(now.getTime() + rule!.lifetimeMinutes * 60_000),
        })),
        skipDuplicates: true,
      });
      return created.count;
    });
  }
  return queued;
}

const deliverySelect = {
  id: true,
  round: true,
  attempts: true,
  association: { include: associationInclude },
  notification: {
    select: {
      id: true,
      kind: true,
      title: true,
      body: true,
      refId: true,
      data: true,
      resolvedAt: true,
      pushRound: true,
    },
  },
} satisfies Prisma.StoreNotificationDeliverySelect;

type Delivery = Prisma.StoreNotificationDeliveryGetPayload<{ select: typeof deliverySelect }>;
type Outcome = 'sent' | 'skipped' | 'held' | 'retry' | 'failed' | 'revoked' | 'contended';

/** O que mudou desde que entrou na fila. Nulo: ainda vale enviar. */
async function skipReason(
  db: PrismaClient,
  { association, notification, round }: Delivery,
  now: Date,
) {
  if (!isStoreStaffPushAssociationAuthorized(association, now)) return 'device_not_allowed';
  const { kind } = notification;
  if (!isNotificationKind(kind)) return 'unknown_kind';
  if (!visibleNotificationKinds(memberTenantAccess(association.membership)).includes(kind)) {
    return 'device_not_allowed';
  }
  if (notification.resolvedAt) return 'resolved';
  if (notification.pushRound !== round) return 'superseded';
  if (kind === 'NEW_ORDER') {
    // Marcar tudo como lido não abre o pedido: aqui só vale a abertura.
    const opened = await openedOrders(db, notification.refId ? [notification.refId] : []);
    return opened.size > 0 ? 'opened' : null;
  }
  const read = await db.storeNotificationRead.count({
    where: { notificationId: notification.id, userId: association.userId },
  });
  return read > 0 ? 'read' : null;
}

async function storeIsClosed(db: PrismaClient, { tenantId, storeId }: Association, now: Date) {
  const { state } = await getEffectiveStoreAvailabilityForTenant(tenantId, storeId, {
    now,
    client: db,
  });
  // Pausada ou suspensa não é "fechada": tem gente na loja ou uma pendência a resolver.
  return state === 'CLOSED_BY_SCHEDULE' || state === 'MANUALLY_CLOSED';
}

function isDaytime(now: Date) {
  const { time } = storeLocalDateTime(now, BILLING_TIME_ZONE);
  return time >= NOTICE_HOURS.from && time < NOTICE_HOURS.until;
}

async function coversManyStores(db: PrismaClient, association: Association) {
  const others = await db.storeStaffPushSubscription.count({
    where: {
      userId: association.userId,
      webPushSubscriptionId: association.webPushSubscriptionId,
      storeId: { not: association.storeId },
      disabledAt: null,
    },
  });
  return others > 0;
}

async function processDelivery(
  db: PrismaClient,
  config: WebPushSenderConfig,
  id: string,
  now: Date,
): Promise<Outcome> {
  const lockToken = crypto.randomUUID();
  const claimed = await db.storeNotificationDelivery.updateMany({
    where: { id, ...sendable(now) },
    data: { status: 'PROCESSING', attempts: { increment: 1 }, lockedAt: now, lockToken },
  });
  if (claimed.count === 0) return 'contended';
  const release = (data: Prisma.StoreNotificationDeliveryUpdateManyMutationInput) =>
    db.storeNotificationDelivery.updateMany({
      where: { id, lockToken },
      data: { lockedAt: null, lockToken: null, ...data },
    });

  const delivery = await db.storeNotificationDelivery.findUniqueOrThrow({
    where: { id },
    select: deliverySelect,
  });
  const { association, notification } = delivery;
  const skip = async (reason: string) => {
    await release({ status: 'SKIPPED', finishedAt: now, lastError: reason });
    return 'skipped' as const;
  };
  try {
    const stale = await skipReason(db, delivery, now);
    if (stale) return await skip(stale);
    const { kind } = notification;
    const rule = isNotificationKind(kind)
      ? pushRule(kind, announcementType(notification.data))
      : null;
    if (!rule || !isNotificationKind(kind)) return await skip('unknown_kind');
    const preferences = await getPushPreferences(association, db);
    if (!wantsPush(rule, preferences)) return await skip('turned_off');
    const held = isPushHeld(rule, preferences, {
      daytime: isDaytime(now),
      storeClosed:
        !rule.urgent && preferences.muteWhenClosed && (await storeIsClosed(db, association, now)),
    });
    if (held) {
      // Esperar não é falha: não gasta tentativa.
      await release({
        status: 'PENDING',
        attempts: { decrement: 1 },
        availableAt: new Date(now.getTime() + HOLD_MS),
      });
      return 'held';
    }

    const push = await buildMerchantStoreNotification({
      ...pushText(kind, notification),
      origin: association.subscription.origin,
      storeId: association.storeId,
      storeName: (await coversManyStores(db, association)) ? association.store.name : null,
      notificationId: notification.id,
      orderId: kind === 'NEW_ORDER' ? notification.refId : null,
    });
    await sendWebPushNotification(config, {
      endpoint: association.subscription.endpoint,
      p256dh: association.subscription.p256dh,
      auth: association.subscription.auth,
      payload: push.payload,
      topic: push.topic,
      ttlSeconds: Math.min(rule.lifetimeMinutes, 6 * 60) * 60,
      urgency: rule.urgent ? 'high' : 'normal',
    });
    await release({ status: 'SENT', finishedAt: now, lastStatusCode: 201, lastError: null });
    return 'sent';
  } catch (error) {
    const failure = webPushFailure(error);
    const outcome = { lastStatusCode: failure.statusCode, lastError: failure.message };
    if (failure.revoked) {
      await release({ status: 'REVOKED', finishedAt: now, ...outcome });
      await revokeWebPushSubscription(
        db,
        association.webPushSubscriptionId,
        `push_${failure.statusCode}`,
        failure.statusCode,
      );
      return 'revoked';
    }
    if (!failure.transient || delivery.attempts >= WEB_PUSH_MAX_DELIVERY_ATTEMPTS) {
      await release({ status: 'FAILED', finishedAt: now, ...outcome });
      return 'failed';
    }
    const retrySeconds = Math.min(
      WEB_PUSH_MAX_RETRY_DELAY_SECONDS,
      failure.retryAfterSeconds ?? getWebPushRetryDelaySeconds(delivery.attempts),
    );
    await release({
      status: 'PENDING',
      availableAt: new Date(now.getTime() + retrySeconds * 1_000),
      ...outcome,
    });
    return 'retry';
  }
}

function sendable(now: Date) {
  return {
    status: { in: ['PENDING', 'PROCESSING'] },
    attempts: { lt: WEB_PUSH_MAX_DELIVERY_ATTEMPTS },
    availableAt: { lte: now },
    expiresAt: { gt: now },
    OR: [
      { lockedAt: null },
      { lockedAt: { lt: new Date(now.getTime() - WEB_PUSH_DELIVERY_LEASE_MS) } },
    ],
  } satisfies Prisma.StoreNotificationDeliveryWhereInput;
}

export async function sendNotificationPushes(
  db: PrismaClient,
  config: WebPushSenderConfig,
  now: Date,
) {
  await db.storeNotificationDelivery.updateMany({
    where: { status: { in: ['PENDING', 'PROCESSING'] }, expiresAt: { lte: now } },
    data: { status: 'SKIPPED', finishedAt: now, lastError: 'expired' },
  });
  const rows = await db.storeNotificationDelivery.findMany({
    where: sendable(now),
    // Pedido novo e problema na entrega vencem primeiro: passam na frente de anúncio.
    orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
    take: SEND_LIMIT,
    select: { id: true },
  });
  const outcomes: Partial<Record<Outcome, number>> = {};
  for (let index = 0; index < rows.length; index += SENDS_AT_ONCE) {
    const batch = rows.slice(index, index + SENDS_AT_ONCE);
    const results = await Promise.allSettled(
      batch.map(({ id }) => processDelivery(db, config, id, now)),
    );
    for (const result of results) {
      // Falha do banco: a trava vence sozinha e a entrega volta para a fila.
      const outcome = result.status === 'fulfilled' ? result.value : 'contended';
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
    }
  }
  return outcomes;
}

/** Falha aqui nunca chega ao pedido nem ao sininho; o minuto seguinte tenta de novo. */
export async function runNotificationPushes(
  db: PrismaClient,
  config: WebPushSenderConfig,
  now = new Date(),
) {
  try {
    const queued = await queueNotificationPushes(db, now);
    const outcomes = await sendNotificationPushes(db, config, now);
    if (queued > 0 || Object.keys(outcomes).length > 0) {
      console.info('[STORE_NOTIFICATION_PUSH_COMPLETED]', { queued, ...outcomes });
    }
  } catch (error) {
    console.error('[STORE_NOTIFICATION_PUSH_FAILED]', {
      error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
    });
  }
}
