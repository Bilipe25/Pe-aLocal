import 'server-only';

import type { PrismaClient } from '@prisma/client';

import { ALL_NOTIFICATION_KINDS, notificationKind } from '@/domain/notifications/kinds';
import { minutesBefore, PRINT_STATION_OFFLINE_MINUTES } from '@/domain/printing/auto-print';
import { optionNameKey } from '@/domain/catalog/option-stock';
import { paymentAlertCopy } from '@/features/stores/payment-alert-copy';
import { findStoppedStores } from '@/server/services/printing-stopped-push.service';
import { sweepAnnouncements } from '@/server/services/platform-announcement-delivery.service';
import { getStoreDayNotice } from '@/server/services/store-day.service';
import { areStoreNotificationsEnabled } from '@/server/services/store-notification.service';
import { syncOrdersNotice } from '@/server/services/store-pendings.service';
import {
  syncBillingNotifications,
  syncClosingNotifications,
  syncInviteNotifications,
  syncReviewNotifications,
} from '@/server/services/store-notification-sources.service';
import {
  ORDER_KINDS,
  publishMissing,
  RECENT_MS,
  reconcileNotifications,
  syncOrderNotifications,
} from '@/server/services/store-notification-sync.service';

// =============================================================================
// Varredura da central de notificações, a cada minuto
// =============================================================================
//
// Cuida do que depende do relógio (pedido esperando, prazo que acabou, fatura
// perto de vencer) e recolhe o que se perdeu no caminho.

const LIMIT = 500;
/** Volta de adicional e fim do prazo só interessam na hora. */
const JUST_ENDED_MS = 2 * 60 * 60_000;
const KEEP_MS = 90 * 24 * 60 * 60_000;
/** Uma vez por hora, em partes. */
const CLEANUP_MINUTE = 47;
const CLEANUP_LIMIT = 2_000;
const INFORMATIVE_KINDS = ALL_NOTIFICATION_KINDS.filter(
  (kind) => !notificationKind(kind).needsAction,
);

export async function sweepOrders(db: PrismaClient, now: Date) {
  const since = new Date(now.getTime() - RECENT_MS);
  const open = await db.storeNotification.findMany({
    where: { kind: { in: [...ORDER_KINDS] }, resolvedAt: null },
    orderBy: { occurredAt: 'desc' },
    take: LIMIT,
    select: { refId: true },
  });
  const waiting = await db.order.findMany({
    where: {
      status: 'PENDING',
      OR: [{ statusChangedAt: { gte: since } }, { scheduledFor: { gte: since } }],
    },
    orderBy: { statusChangedAt: 'desc' },
    take: LIMIT,
    select: { id: true },
  });
  const reported = await db.order.findMany({
    where: {
      paymentStatus: 'CUSTOMER_REPORTED_PAID',
      status: { not: 'CANCELLED' },
      payment: { is: { reportedAt: { gte: since } } },
    },
    orderBy: { createdAt: 'desc' },
    take: LIMIT,
    select: { id: true },
  });
  const issues = await db.courierStop.findMany({
    where: { issue: { not: null } },
    orderBy: { assignedAt: 'desc' },
    take: LIMIT,
    select: { orderId: true },
  });
  return syncOrderNotifications(
    db,
    [
      ...open.flatMap((row) => (row.refId ? [row.refId] : [])),
      ...waiting.map((row) => row.id),
      ...reported.map((row) => row.id),
      ...issues.map((row) => row.orderId),
    ],
    now,
  );
}

export async function sweepPrinting(db: PrismaClient, now: Date) {
  const offlineBefore = minutesBefore(now, PRINT_STATION_OFFLINE_MINUTES);
  // Sem pedido na fila a parada não aparece mais na busca, mas continua parada: só
  // o computador voltar (ou a impressão ser desligada) encerra o aviso.
  const open = await db.storeNotification.findMany({
    where: { kind: 'PRINTING_STOPPED', resolvedAt: null },
    select: { id: true, storeId: true },
  });
  const changed = new Set<string>();
  if (open.length > 0) {
    const stillStopped = new Set(
      (
        await db.storePrintSettings.findMany({
          where: {
            storeId: { in: open.map((row) => row.storeId) },
            autoPrintEnabled: true,
            OR: [{ stationSeenAt: null }, { stationSeenAt: { lt: offlineBefore } }],
          },
          select: { storeId: true },
        })
      ).map((row) => row.storeId),
    );
    const back = open.filter((row) => !stillStopped.has(row.storeId));
    if (back.length > 0) {
      await db.storeNotification.updateMany({
        where: { id: { in: back.map((row) => row.id) }, resolvedAt: null },
        data: { resolvedAt: now, resolvedReason: 'done' },
      });
      for (const row of back) changed.add(row.storeId);
    }
  }
  const stopped = await findStoppedStores(db, now, LIMIT, { includeAlerted: true });
  const published = await publishMissing(
    db,
    stopped.map((row) => ({
      tenantId: row.tenantId,
      storeId: row.storeId,
      kind: 'PRINTING_STOPPED',
      // Uma vez por parada: o último sinal do computador só muda quando ele volta.
      dedupeKey: `print-stopped:${row.storeId}:${row.stationSeenAt?.getTime() ?? 'never'}`,
      title: 'A impressão automática parou',
      body: `Há pedido esperando para imprimir. Confira ${row.stationName ? `o computador "${row.stationName.slice(0, 60)}"` : 'o computador que imprime'}.`,
      occurredAt: now,
    })),
  );
  return new Set([...changed, ...published]);
}

const PAYMENT_KINDS = ['PAYMENT_PROBLEM', 'PAYMENT_ACCOUNT'];
const paymentAlertId = (dedupeKey: string) => dedupeKey.split(':')[1] ?? '';

export async function sweepPaymentAlerts(db: PrismaClient, now: Date) {
  const alerts = await db.paymentProviderAlert.findMany({
    where: {
      status: 'OPEN',
      priority: 'CRITICAL',
      storeId: { not: null },
      tenantId: { not: null },
    },
    orderBy: { lastOccurredAt: 'desc' },
    take: LIMIT,
    select: {
      id: true,
      code: true,
      tenantId: true,
      storeId: true,
      orderId: true,
      lastOccurredAt: true,
    },
  });
  const openNotices = await db.storeNotification.findMany({
    where: { kind: { in: PAYMENT_KINDS }, resolvedAt: null },
    select: { dedupeKey: true },
  });
  const openKey = new Map(openNotices.map((row) => [paymentAlertId(row.dedupeKey), row.dedupeKey]));
  const recent = now.getTime() - RECENT_MS;
  return reconcileNotifications(
    db,
    { kind: { in: PAYMENT_KINDS } },
    alerts
      // Alerta antigo não vira aviso quando a central é ligada.
      .filter((alert) => openKey.has(alert.id) || alert.lastOccurredAt.getTime() >= recent)
      .map((alert) => {
        const copy = paymentAlertCopy(alert.code);
        return {
          tenantId: alert.tenantId!,
          storeId: alert.storeId!,
          kind: alert.orderId ? 'PAYMENT_PROBLEM' : 'PAYMENT_ACCOUNT',
          // O mesmo alerta pode reabrir depois de resolvido: aí é um aviso novo.
          dedupeKey:
            openKey.get(alert.id) ?? `payment-alert:${alert.id}:${alert.lastOccurredAt.getTime()}`,
          title: copy.title,
          body: copy.action,
          refId: alert.orderId,
          occurredAt: alert.lastOccurredAt,
        };
      }),
  );
}

/** Adicionais que voltaram juntos viram um aviso só. */
export async function sweepOptionsBack(db: PrismaClient, now: Date) {
  const options = await db.productOption.findMany({
    where: {
      unavailableUntil: { gt: new Date(now.getTime() - JUST_ENDED_MS), lte: now },
      isAvailable: true,
      archivedAt: null,
      group: { archivedAt: null, isActive: true, product: { archivedAt: null } },
    },
    orderBy: { name: 'asc' },
    take: 2_000,
    select: {
      name: true,
      unavailableUntil: true,
      group: { select: { product: { select: { tenantId: true, storeId: true } } } },
    },
  });
  const groups = new Map<
    string,
    { tenantId: string; storeId: string; until: Date; names: Map<string, string> }
  >();
  for (const { name, unavailableUntil, group } of options) {
    const { tenantId, storeId } = group.product;
    const until = unavailableUntil!;
    const key = `${storeId}:${until.getTime()}`;
    const entry = groups.get(key) ?? { tenantId, storeId, until, names: new Map() };
    entry.names.set(optionNameKey(name), name.trim());
    groups.set(key, entry);
  }
  return publishMissing(
    db,
    [...groups.values()].map(({ tenantId, storeId, until, names }) => {
      const list = [...names.values()];
      return {
        tenantId,
        storeId,
        kind: 'OPTION_BACK',
        dedupeKey: `option-back:${storeId}:${until.getTime()}`,
        title:
          list.length === 1
            ? `${list[0]!.slice(0, 80)} voltou a ser vendido`
            : `${list.length} adicionais voltaram a ser vendidos`,
        body: list.length === 1 ? 'A pausa de hoje acabou.' : `${list.join(', ')}.`,
        occurredAt: until,
      };
    }),
  );
}

export async function sweepExtraPrep(db: PrismaClient, now: Date) {
  const ended = await db.storeSettings.findMany({
    where: {
      extraPrepMinutes: { not: null },
      extraPrepUntil: { gt: new Date(now.getTime() - JUST_ENDED_MS), lte: now },
    },
    take: LIMIT,
    select: { extraPrepUntil: true, store: { select: { id: true, tenantId: true } } },
  });
  return publishMissing(
    db,
    ended.map(({ extraPrepUntil, store }) => ({
      tenantId: store.tenantId,
      storeId: store.id,
      kind: 'PREP_TIME_ENDED',
      dedupeKey: `prep-ended:${store.id}:${extraPrepUntil!.getTime()}`,
      title: 'O "Mais tempo" acabou',
      body: 'O prazo dos pedidos voltou ao normal.',
      occurredAt: extraPrepUntil!,
    })),
  );
}

export async function sweepClosing(db: PrismaClient, now: Date) {
  const stores = await db.store.findMany({
    where: {
      isActive: true,
      tenant: { status: 'ACTIVE' },
      closingSettings: { is: { enabled: true } },
    },
    select: { id: true, tenantId: true },
  });
  const changed = new Set<string>();
  for (const { id: storeId, tenantId } of stores) {
    try {
      const notice = await getStoreDayNotice({ tenantId, storeId }, now);
      const stores = await syncClosingNotifications(
        db,
        { tenantId, storeId },
        notice?.forgotten ?? [],
      );
      for (const store of stores) changed.add(store);
    } catch (error) {
      // Uma loja com problema não segura as outras.
      logFailure('closing', error);
    }
  }
  return changed;
}

/**
 * Guarda 90 dias do que já foi resolvido ou só informa. Pendência fica até alguém
 * resolver. Quem leu cada anúncio continua no histórico do Super Admin.
 */
export async function cleanUpNotifications(db: PrismaClient, now: Date) {
  const before = new Date(now.getTime() - KEEP_MS);
  const old = await db.storeNotification.findMany({
    where: {
      occurredAt: { lt: before },
      OR: [{ resolvedAt: { lt: before } }, { kind: { in: INFORMATIVE_KINDS } }],
    },
    orderBy: { occurredAt: 'asc' },
    take: CLEANUP_LIMIT,
    select: { id: true },
  });
  if (old.length > 0) {
    await db.storeNotification.deleteMany({ where: { id: { in: old.map((row) => row.id) } } });
  }
  // Nada disso está na tela de alguém agora: não precisa de sinal.
  return new Set<string>();
}

function logFailure(step: string, error: unknown) {
  console.error('[STORE_NOTIFICATION_SWEEP_FAILED]', {
    step,
    error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
  });
}

/** Rodar dentro de `withDatabaseClient`: a leitura do dia usa o cliente do escopo. */
export async function runStoreNotificationSweep(
  db: PrismaClient,
  signal: (storeId: string) => Promise<void>,
  now = new Date(),
) {
  if (!areStoreNotificationsEnabled()) return { changedStores: 0 };
  const minute = now.getUTCMinutes();
  const steps: [string, () => Promise<Set<string>>][] = [
    ['orders', () => sweepOrders(db, now)],
    ['printing', () => sweepPrinting(db, now)],
    ['payment-alerts', () => sweepPaymentAlerts(db, now)],
    ['announcements', () => sweepAnnouncements(db, now)],
    ['late-orders', () => syncOrdersNotice(db, 'LATE_ORDERS', null, now)],
  ];
  if (minute % 5 === 1)
    steps.push(['stale-orders', () => syncOrdersNotice(db, 'STALE_ORDERS', null, now)]);
  if (minute % 5 === 2) {
    steps.push(
      ['options-back', () => sweepOptionsBack(db, now)],
      ['extra-prep', () => sweepExtraPrep(db, now)],
    );
  }
  // Logo depois da tarefa da cobrança, que cria as faturas no minuto 8.
  if (minute % 10 === 9) {
    steps.push(
      ['billing', () => syncBillingNotifications(db, null, now)],
      ['reviews', () => syncReviewNotifications(db, null, now)],
      ['invites', () => syncInviteNotifications(db, null, now)],
    );
  }
  if (minute % 10 === 4) steps.push(['closing', () => sweepClosing(db, now)]);
  if (minute === CLEANUP_MINUTE) steps.push(['cleanup', () => cleanUpNotifications(db, now)]);

  const changed = new Set<string>();
  // Em sequência: a tarefa divide poucas conexões com o resto do minuto.
  for (const [name, run] of steps) {
    try {
      for (const storeId of await run()) changed.add(storeId);
    } catch (error) {
      logFailure(name, error);
    }
  }
  // Um sinal por loja, por mais coisas que tenham mudado.
  await Promise.all([...changed].map(signal));
  return { changedStores: changed.size };
}
