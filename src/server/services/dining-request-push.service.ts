import type { PrismaClient } from '@prisma/client';

import { operationalOutboxQueueMessageSchema } from '@/domain/operational-events';
import { buildMerchantDiningRequestNotification } from '@/lib/web-push/merchant-notification';
import { hasTenantPermission, Permission, memberTenantAccess } from '@/server/permissions';
import { isStoreStaffPushAssociationAuthorized } from '@/server/services/store-staff-push-access';
import { revokeWebPushSubscription } from '@/server/services/web-push-revocation.service';
import {
  sendWebPushNotification,
  webPushFailure,
  type WebPushSenderConfig,
} from '@/server/services/web-push-sender';

/** Chamado parado há mais que isto já foi visto no Salão ou perdeu o sentido. */
const DINING_REQUEST_PUSH_WINDOW_MS = 10 * 60_000;

/**
 * Avisa os aparelhos da equipe quando uma mesa chama ou pede a conta. Só na
 * primeira passagem do evento pela fila: novas tentativas do tempo real não
 * repetem o aviso no celular.
 */
export async function notifyStaffAboutDiningRequest(
  db: PrismaClient,
  config: WebPushSenderConfig,
  rawMessage: unknown,
  now = new Date(),
) {
  const parsed = operationalOutboxQueueMessageSchema.safeParse(rawMessage);
  if (!parsed.success) return { sent: 0 };
  const event = await db.operationalOutboxEvent.findUnique({
    where: { id: parsed.data.eventId },
    select: {
      eventType: true,
      status: true,
      attempts: true,
      tenantId: true,
      storeId: true,
      aggregateId: true,
    },
  });
  if (
    event?.eventType !== 'DINING_REQUEST_OPENED' ||
    event.status !== 'PENDING' ||
    event.attempts > 0
  ) {
    return { sent: 0 };
  }

  const request = await db.diningTableServiceRequest.findFirst({
    where: {
      tenantId: event.tenantId,
      storeId: event.storeId,
      diningTableSessionId: event.aggregateId,
      status: 'OPEN',
      createdAt: { gte: new Date(now.getTime() - DINING_REQUEST_PUSH_WINDOW_MS) },
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      type: true,
      diningTableSession: { select: { diningTable: { select: { label: true } } } },
    },
  });
  if (!request) return { sent: 0 };

  const associations = await db.storeStaffPushSubscription.findMany({
    where: { tenantId: event.tenantId, storeId: event.storeId, disabledAt: null },
    include: {
      membership: { include: { tenant: true, user: true } },
      store: true,
      subscription: true,
    },
  });
  const byDevice = new Map(
    associations
      .filter(
        (association) =>
          isStoreStaffPushAssociationAuthorized(association, now) &&
          hasTenantPermission(
            memberTenantAccess(association.membership),
            Permission.VIEW_DINING_ROOM,
          ),
      )
      .map((association) => [association.webPushSubscriptionId, association]),
  );

  const results = await Promise.all(
    [...byDevice.values()].map(async (association) => {
      const notification = buildMerchantDiningRequestNotification({
        origin: association.subscription.origin,
        storeId: association.storeId,
        storeName: association.store.name,
        requestId: request.id,
        requestType: request.type,
        tableLabel: request.diningTableSession.diningTable.label,
      });
      try {
        await sendWebPushNotification(config, {
          endpoint: association.subscription.endpoint,
          p256dh: association.subscription.p256dh,
          auth: association.subscription.auth,
          payload: notification.payload,
          topic: notification.topic,
          ttlSeconds: 10 * 60,
          urgency: 'high',
        });
        return true;
      } catch (error) {
        const failure = webPushFailure(error);
        if (failure.revoked) {
          await revokeWebPushSubscription(
            db,
            association.webPushSubscriptionId,
            `push_${failure.statusCode}`,
            failure.statusCode,
          );
        }
        console.warn('[DINING_REQUEST_PUSH_FAILED]', {
          requestId: request.id,
          statusCode: failure.statusCode ?? null,
        });
        return false;
      }
    }),
  );
  return { sent: results.filter(Boolean).length };
}
