import 'server-only';

import type { Prisma, PrismaClient } from '@prisma/client';

import type { NotificationKind } from '@/domain/notifications/kinds';
import { SCHEDULED_ORDER_RELEASE_LEAD_MINUTES } from '@/features/stores/scheduling';
import { formatCurrency } from '@/lib/utils';
import { getDb } from '@/server/database/client';
import { returning as RETURNING_TO_STORE } from '@/server/services/courier-ledger';
import {
  areStoreNotificationsEnabled,
  publishStoreNotification,
  type NotificationInput,
  type NotificationScope,
} from '@/server/services/store-notification.service';
import { refreshStaleOrdersNotice } from '@/server/services/store-pendings.service';

// =============================================================================
// Avisos de pedido, tirados da situação atual do pedido
// =============================================================================
//
// Nada aqui depende da ordem nem da quantidade de eventos: a cada chamada, o que
// deveria estar pendente é comparado com o que está. Por isso pode rodar no envio
// do evento, na fila e na varredura de cada minuto sem duplicar nem esquecer.

type Db = PrismaClient | Prisma.TransactionClient;

export type DesiredNotification = NotificationScope & NotificationInput;

/** Decisão do lojista: em todas as lojas, 4 minutos sem ninguém aceitar. */
export const ORDER_LATE_MINUTES = 4;
/** Pedido antigo não vira aviso quando a central é ligada. */
export const RECENT_MS = 24 * 60 * 60_000;

export const ORDER_KINDS = [
  'NEW_ORDER',
  'ORDER_LATE',
  'PIX_TO_CONFIRM',
  'DELIVERY_ISSUE',
] as const satisfies NotificationKind[];

const keyOf = (item: { storeId: string; dedupeKey: string }) => `${item.storeId}|${item.dedupeKey}`;

/**
 * Cria o que falta e encerra o que deixou de valer. `openWhere` limita quais avisos
 * abertos podem ser encerrados. Devolve as lojas em que algo mudou.
 */
export async function reconcileNotifications(
  db: Db,
  openWhere: Prisma.StoreNotificationWhereInput,
  desired: DesiredNotification[],
): Promise<Set<string>> {
  const open = await db.storeNotification.findMany({
    where: { ...openWhere, resolvedAt: null },
    select: { id: true, storeId: true, dedupeKey: true },
  });
  const wanted = new Set(desired.map(keyOf));
  const current = new Set(open.map(keyOf));
  const changed = new Set<string>();

  const over = open.filter((row) => !wanted.has(keyOf(row)));
  if (over.length > 0) {
    await db.storeNotification.updateMany({
      where: { id: { in: over.map((row) => row.id) }, resolvedAt: null },
      data: { resolvedAt: new Date(), resolvedReason: 'done' },
    });
    for (const row of over) changed.add(row.storeId);
  }
  for (const item of desired) {
    if (current.has(keyOf(item)) && !item.update) continue;
    if (await publishStoreNotification(item, item, db)) changed.add(item.storeId);
  }
  return changed;
}

/** Avisos que só informam: cria os que ainda não existem. */
export async function publishMissing(db: Db, items: DesiredNotification[]): Promise<Set<string>> {
  const changed = new Set<string>();
  if (items.length === 0) return changed;
  const existing = new Set(
    (
      await db.storeNotification.findMany({
        where: {
          storeId: { in: [...new Set(items.map((item) => item.storeId))] },
          dedupeKey: { in: [...new Set(items.map((item) => item.dedupeKey))] },
        },
        select: { storeId: true, dedupeKey: true },
      })
    ).map(keyOf),
  );
  for (const item of items) {
    if (existing.has(keyOf(item))) continue;
    if (await publishStoreNotification(item, item, db)) changed.add(item.storeId);
  }
  return changed;
}

const orderSelect = {
  id: true,
  tenantId: true,
  storeId: true,
  orderNumber: true,
  customerName: true,
  total: true,
  modality: true,
  origin: true,
  status: true,
  statusChangedAt: true,
  scheduledFor: true,
  paymentStatus: true,
  payment: { select: { provider: true, reportedAt: true } },
} satisfies Prisma.OrderSelect;

type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

const MODALITY = { DELIVERY: 'Entrega', PICKUP: 'Retirada', DINE_IN: 'Mesa' } as const;
const FINISHED = ['DELIVERED', 'CANCELLED'];

/** Agendado só começa a contar quando entra na janela de preparo, como no alerta atual. */
function waitingSince(order: Pick<OrderRow, 'statusChangedAt' | 'scheduledFor'>) {
  const release = order.scheduledFor
    ? order.scheduledFor.getTime() - SCHEDULED_ORDER_RELEASE_LEAD_MINUTES * 60_000
    : 0;
  return Math.max(order.statusChangedAt.getTime(), release);
}

export function desiredOrderNotifications(
  order: OrderRow,
  stop: { issue: string | null; assignedAt: Date } | undefined,
  now: Date,
): DesiredNotification[] {
  const base = { tenantId: order.tenantId, storeId: order.storeId, refId: order.id };
  const number = `#${order.orderNumber}`;
  const firstName = order.customerName?.trim().split(/\s+/)[0]?.slice(0, 40) || null;
  const wanted: DesiredNotification[] = [];

  // Venda do balcão foi feita pela própria loja: não é novidade para ninguém.
  if (order.status === 'PENDING' && order.origin !== 'POS') {
    wanted.push({
      ...base,
      kind: 'NEW_ORDER',
      dedupeKey: `order:${order.id}`,
      title: `Pedido novo ${number}`,
      body: [firstName, formatCurrency(order.total), MODALITY[order.modality]]
        .filter(Boolean)
        .join(' · '),
      data: {
        orderNumber: order.orderNumber,
        firstName,
        totalCents: order.total,
        modality: order.modality,
      },
      occurredAt: order.statusChangedAt,
    });
    const lateAt = waitingSince(order) + ORDER_LATE_MINUTES * 60_000;
    if (lateAt <= now.getTime()) {
      wanted.push({
        ...base,
        kind: 'ORDER_LATE',
        dedupeKey: `order-late:${order.id}`,
        title: `Pedido ${number} está esperando`,
        body: `Mais de ${ORDER_LATE_MINUTES} minutos sem ninguém aceitar.`,
        occurredAt: new Date(lateAt),
      });
    }
  }
  if (
    order.paymentStatus === 'CUSTOMER_REPORTED_PAID' &&
    order.status !== 'CANCELLED' &&
    !order.payment?.provider
  ) {
    const reportedAt = order.payment?.reportedAt ?? null;
    wanted.push({
      ...base,
      kind: 'PIX_TO_CONFIRM',
      dedupeKey: `pix:${order.id}:${reportedAt?.getTime() ?? 0}`,
      title: `Confira o Pix do pedido ${number}`,
      body: `${firstName ?? 'O cliente'} avisou que pagou ${formatCurrency(order.total)}.`,
      occurredAt: reportedAt ?? now,
    });
  }
  // Pedido de volta para a loja foi a própria loja que decidiu: não é aviso novo.
  if (stop?.issue && stop.issue !== RETURNING_TO_STORE && !FINISHED.includes(order.status)) {
    wanted.push({
      ...base,
      kind: 'DELIVERY_ISSUE',
      dedupeKey: `delivery-issue:${order.id}:${stop.assignedAt.getTime()}`,
      title: `Problema na entrega do pedido ${number}`,
      body: stop.issue,
      occurredAt: now,
    });
  }
  return wanted;
}

/** Deixa os avisos destes pedidos iguais à situação deles agora. */
export async function syncOrderNotifications(
  db: Db,
  orderIds: string[],
  now = new Date(),
): Promise<Set<string>> {
  const ids = [...new Set(orderIds)];
  if (ids.length === 0) return new Set();
  const [orders, stops] = [
    await db.order.findMany({ where: { id: { in: ids } }, select: orderSelect }),
    await db.courierStop.findMany({
      where: { orderId: { in: ids }, issue: { not: null } },
      select: { orderId: true, issue: true, assignedAt: true },
    }),
  ];
  const stopOf = new Map(stops.map((stop) => [stop.orderId, stop]));
  return reconcileNotifications(
    db,
    {
      kind: { in: [...ORDER_KINDS] },
      refId: { in: ids },
      storeId: { in: [...new Set(orders.map((order) => order.storeId))] },
    },
    orders.flatMap((order) => desiredOrderNotifications(order, stopOf.get(order.id), now)),
  );
}

function logFailure(error: unknown) {
  console.error('[STORE_NOTIFICATION_SYNC_FAILED]', {
    error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
  });
}

/**
 * Para quem acabou de gravar algo no pedido. O pedido já está salvo: falha aqui
 * nunca chega a quem comprou nem a quem aceitou; a varredura corrige em um minuto.
 */
export async function syncOrdersAfterCommit(orderIds: string[], db: Db = getDb()) {
  if (!areStoreNotificationsEnabled()) return;
  try {
    await syncOrderNotifications(db, orderIds);
    await refreshStaleOrdersNotice(db, orderIds);
  } catch (error) {
    logFailure(error);
  }
}

/** O mesmo, a partir dos eventos gravados junto com o pedido. */
export async function syncOrderEventsAfterCommit(eventIds: string[]) {
  if (!areStoreNotificationsEnabled()) return;
  try {
    const db = getDb();
    const events = await db.orderOutboxEvent.findMany({
      where: { id: { in: eventIds } },
      select: { orderId: true },
    });
    const orderIds = events.map((event) => event.orderId);
    await syncOrderNotifications(db, orderIds);
    await refreshStaleOrdersNotice(db, orderIds);
  } catch (error) {
    logFailure(error);
  }
}
