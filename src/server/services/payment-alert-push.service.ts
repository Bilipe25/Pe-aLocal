import type { PrismaClient } from '@prisma/client';

import { paymentAlertCopy } from '@/features/stores/payment-alert-copy';
import { buildMerchantPaymentAlertNotification } from '@/lib/web-push/merchant-notification';
import { hasTenantPermission, Permission, memberTenantAccess } from '@/server/permissions';
import { isStoreStaffPushAssociationAuthorized } from '@/server/services/store-staff-push-access';
import { revokeWebPushSubscription } from '@/server/services/web-push-revocation.service';
import {
  sendWebPushNotification,
  webPushFailure,
  type WebPushSenderConfig,
} from '@/server/services/web-push-sender';

/** Só alertas recentes: um alerta antigo não vira push atrasado depois do deploy. */
const PAYMENT_ALERT_PUSH_WINDOW_MS = 24 * 60 * 60_000;

/**
 * Avisa por push os aparelhos de quem pode resolver problemas de pagamento
 * (proprietário e gerente, pela permissão de estorno) quando surge um alerta
 * crítico de pagamento online: conta desconectada, renovação falhando, Pix pago
 * que precisa de ação, estorno ou contestação. Cada alerta avisa uma vez; a
 * marcação vem antes do envio para que duas execuções ao mesmo tempo não mandem
 * duas vezes.
 */
export async function notifyStoresAboutPaymentAlerts(
  db: PrismaClient,
  config: WebPushSenderConfig,
  options: { limit?: number; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  const alerts = await db.paymentProviderAlert.findMany({
    where: {
      status: 'OPEN',
      priority: 'CRITICAL',
      storeId: { not: null },
      tenantId: { not: null },
      pushNotifiedAt: null,
      firstOccurredAt: { gte: new Date(now.getTime() - PAYMENT_ALERT_PUSH_WINDOW_MS) },
    },
    orderBy: { firstOccurredAt: 'asc' },
    take: options.limit ?? 20,
    select: { id: true, code: true, tenantId: true, storeId: true },
  });

  let notified = 0;
  let sent = 0;
  for (const alert of alerts) {
    const claim = await db.paymentProviderAlert.updateMany({
      where: { id: alert.id, pushNotifiedAt: null },
      data: { pushNotifiedAt: now },
    });
    if (claim.count === 0) continue;
    notified += 1;

    const associations = await db.storeStaffPushSubscription.findMany({
      where: { tenantId: alert.tenantId!, storeId: alert.storeId!, disabledAt: null },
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
            isStoreStaffPushAssociationAuthorized(association) &&
            hasTenantPermission(
              memberTenantAccess(association.membership),
              Permission.REFUND_PAYMENT,
            ),
        )
        .map((association) => [association.webPushSubscriptionId, association]),
    );
    const copy = paymentAlertCopy(alert.code);
    for (const association of byDevice.values()) {
      const notification = buildMerchantPaymentAlertNotification({
        origin: association.subscription.origin,
        storeId: association.storeId,
        storeName: association.store.name,
        alertId: alert.id,
        title: copy.title,
      });
      try {
        await sendWebPushNotification(config, {
          endpoint: association.subscription.endpoint,
          p256dh: association.subscription.p256dh,
          auth: association.subscription.auth,
          payload: notification.payload,
          topic: notification.topic,
          ttlSeconds: 6 * 60 * 60,
          urgency: 'high',
        });
        sent += 1;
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
        console.warn('[PAYMENT_ALERT_PUSH_FAILED]', {
          alertId: alert.id,
          statusCode: failure.statusCode ?? null,
        });
      }
    }
  }
  return { alerts: alerts.length, notified, sent };
}
