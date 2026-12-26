import { Prisma, type PrismaClient } from '@prisma/client';

import {
  AUTO_PRINT_BACKLOG_MINUTES,
  minutesBefore,
  PRINT_STATION_OFFLINE_MINUTES,
} from '@/domain/printing/auto-print';
import { SCHEDULED_ORDER_RELEASE_LEAD_MINUTES } from '@/features/stores/scheduling';
import { buildMerchantPrintingStoppedNotification } from '@/lib/web-push/merchant-notification';
import { isStoreStaffPushAssociationAuthorized } from '@/server/services/store-staff-push-access';
import { revokeWebPushSubscription } from '@/server/services/web-push-revocation.service';
import {
  sendWebPushNotification,
  webPushFailure,
  type WebPushSenderConfig,
} from '@/server/services/web-push-sender';

/** Tempo para o computador que acabou de abrir imprimir antes de alguém ser avisado. */
const GRACE_MINUTES = 1;
/** Enquanto continuar parada, a mesma loja só é avisada de novo depois disso. */
const REPEAT_MINUTES = 120;

interface StoppedStore {
  id: string;
  tenantId: string;
  storeId: string;
  stationName: string | null;
  stationSeenAt: Date | null;
  stationAlertedAt: Date | null;
}

/** Lojas com pedido na hora de imprimir e o computador que imprime sem dar sinal. */
export function findStoppedStores(
  db: PrismaClient,
  now: Date,
  limit: number,
  { includeAlerted = false }: { includeAlerted?: boolean } = {},
) {
  return db.$queryRaw<StoppedStore[]>(Prisma.sql`
    SELECT
      settings."id",
      settings."tenantId",
      settings."storeId",
      settings."stationName",
      settings."stationSeenAt",
      settings."stationAlertedAt"
    FROM "store_print_settings" settings
    INNER JOIN "stores"
      ON "stores"."id" = settings."storeId" AND "stores"."tenantId" = settings."tenantId"
    INNER JOIN "tenants" ON "tenants"."id" = settings."tenantId"
    INNER JOIN "store_entitlements" entitlements
      ON entitlements."storeId" = settings."storeId"
      AND entitlements."tenantId" = settings."tenantId"
    WHERE settings."autoPrintEnabled" = true
      AND entitlements."orderPrintingEnabled" = true
      AND "stores"."isActive" = true
      AND "tenants"."status" = 'ACTIVE'
      AND (
        settings."stationSeenAt" IS NULL
        OR settings."stationSeenAt" < ${minutesBefore(now, PRINT_STATION_OFFLINE_MINUTES)}
      )
      -- Uma vez por parada: voltar a funcionar libera o próximo aviso.
      AND (
        ${includeAlerted}::boolean
        OR settings."stationAlertedAt" IS NULL
        OR settings."stationAlertedAt" < settings."stationSeenAt"
        OR settings."stationAlertedAt" < ${minutesBefore(now, REPEAT_MINUTES)}
      )
      AND EXISTS (
        SELECT 1
        FROM "orders"
        CROSS JOIN LATERAL (
          -- Mesma regra de autoPrintDueAt: no aceite; agendado, 1 h antes ou no início do preparo.
          SELECT LEAST(
            GREATEST(
              orders."acceptedAt",
              orders."scheduledFor"
                - ${SCHEDULED_ORDER_RELEASE_LEAD_MINUTES}::int * INTERVAL '1 minute'
            ),
            orders."preparingAt"
          ) AS "at"
        ) due
        WHERE orders."tenantId" = settings."tenantId"
          AND orders."storeId" = settings."storeId"
          AND orders."status" IN ('CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
          AND orders."acceptedAt" IS NOT NULL
          AND due."at" >= settings."autoPrintSince"
          AND due."at" >= ${minutesBefore(now, AUTO_PRINT_BACKLOG_MINUTES)}
          AND due."at" <= ${minutesBefore(now, GRACE_MINUTES)}
          AND (
            (settings."kitchenCopy" AND NOT EXISTS (
              SELECT 1 FROM "order_print_jobs" jobs
              WHERE jobs."orderId" = orders."id" AND jobs."copy" = 'KITCHEN'
                AND jobs."status" IN ('PRINTED', 'DISMISSED')
            ))
            OR (
              settings."courierCopy" AND orders."modality" = 'DELIVERY' AND NOT EXISTS (
                SELECT 1 FROM "order_print_jobs" jobs
                WHERE jobs."orderId" = orders."id" AND jobs."copy" = 'COURIER'
                  AND jobs."status" IN ('PRINTED', 'DISMISSED')
              )
            )
          )
      )
    ORDER BY settings."stationAlertedAt" ASC NULLS FIRST, settings."id" ASC
    LIMIT ${limit}
  `);
}

/**
 * Avisa os aparelhos da equipe (os mesmos que recebem novos pedidos) quando a
 * impressão automática parou com pedido esperando. A marcação vem antes do
 * envio para que duas execuções ao mesmo tempo não avisem duas vezes.
 */
export async function notifyStoresAboutStoppedPrinting(
  db: PrismaClient,
  config: WebPushSenderConfig,
  options: { limit?: number; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  const stores = await findStoppedStores(db, now, options.limit ?? 20);
  let notified = 0;
  let sent = 0;
  for (const stopped of stores) {
    const claim = await db.storePrintSettings.updateMany({
      where: { id: stopped.id, stationAlertedAt: stopped.stationAlertedAt },
      data: { stationAlertedAt: now },
    });
    if (claim.count === 0) continue;
    notified += 1;

    const associations = await db.storeStaffPushSubscription.findMany({
      where: { tenantId: stopped.tenantId, storeId: stopped.storeId, disabledAt: null },
      include: {
        membership: { include: { tenant: true, user: true } },
        store: true,
        subscription: true,
      },
    });
    const byDevice = new Map(
      associations
        .filter((association) => isStoreStaffPushAssociationAuthorized(association, now))
        .map((association) => [association.webPushSubscriptionId, association]),
    );
    for (const association of byDevice.values()) {
      const notification = buildMerchantPrintingStoppedNotification({
        origin: association.subscription.origin,
        storeId: association.storeId,
        storeName: association.store.name,
        stationName: stopped.stationName,
      });
      try {
        await sendWebPushNotification(config, {
          endpoint: association.subscription.endpoint,
          p256dh: association.subscription.p256dh,
          auth: association.subscription.auth,
          payload: notification.payload,
          topic: notification.topic,
          ttlSeconds: AUTO_PRINT_BACKLOG_MINUTES * 60,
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
        console.warn('[PRINTING_STOPPED_PUSH_REJECTED]', {
          storeId: stopped.storeId,
          statusCode: failure.statusCode ?? null,
        });
      }
    }
  }
  return { stores: stores.length, notified, sent };
}
