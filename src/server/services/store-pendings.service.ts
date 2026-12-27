import 'server-only';

import type { Prisma, PrismaClient } from '@prisma/client';

import type { NotificationKind } from '@/domain/notifications/kinds';
import {
  asksForReply,
  lateOrdersCopy,
  LOW_RATING,
  PENDING_REVIEW_DAYS,
  pendingReviewsCopy,
  staleOrdersCopy,
} from '@/domain/notifications/pendings';
import { STALE_ACTIVE_ORDER_HOURS } from '@/domain/orders/order-lateness';
import { SCHEDULED_ORDER_RELEASE_LEAD_MINUTES } from '@/features/stores/scheduling';
import { ORDER_ACTIVE_STATUSES } from '@/features/orders/query-constants';

// =============================================================================
// Pendências da loja: uma regra só para a Visão geral, a Central e o sininho
// =============================================================================

type Db = PrismaClient | Prisma.TransactionClient;
type StoreScope = { tenantId: string; storeId: string };

const HOUR = 60 * 60_000;
/** Quem já leu volta a ver o aviso agrupado como novo depois deste tempo. */
const REMIND_AFTER_MS = 24 * HOUR;

export const REVIEW_REPLY_ENTITY = 'OrderReviewReply';

/** Pedidos imediatos ou agendados que já entraram na janela de preparo. */
export function releasedScheduleCondition(now: Date): Prisma.OrderWhereInput {
  return {
    OR: [
      { scheduledFor: null },
      {
        scheduledFor: {
          lte: new Date(now.getTime() + SCHEDULED_ORDER_RELEASE_LEAD_MINUTES * 60_000),
        },
      },
    ],
  };
}

export function staleActiveCutoff(now: Date) {
  return new Date(now.getTime() - STALE_ACTIVE_ORDER_HOURS * HOUR);
}

/**
 * Pedido em aberto feito há mais de 24 h, ou agendado para antes disso: quase sempre
 * esquecido sem concluir. Mexer nele hoje não o traz de volta para as colunas.
 */
export function staleActiveCondition(now: Date): Prisma.OrderWhereInput {
  const cutoff = staleActiveCutoff(now);
  return {
    OR: [{ scheduledFor: null, createdAt: { lt: cutoff } }, { scheduledFor: { lt: cutoff } }],
  };
}

export function freshActiveCondition(now: Date): Prisma.OrderWhereInput {
  const cutoff = staleActiveCutoff(now);
  return {
    OR: [{ scheduledFor: null, createdAt: { gte: cutoff } }, { scheduledFor: { gte: cutoff } }],
  };
}

/** Regra única de atraso, a mesma de `isOrderLate`: passou do fim da previsão. */
export function lateOrdersCondition(now: Date): Prisma.OrderWhereInput {
  return { promisedFulfillmentMaxAt: { lt: now } };
}

/** Atrasados de agora; os antigos têm lista e aviso próprios. */
export function lateOrdersWhere(now: Date): Prisma.OrderWhereInput {
  return {
    status: { in: ORDER_ACTIVE_STATUSES },
    AND: [releasedScheduleCondition(now), freshActiveCondition(now), lateOrdersCondition(now)],
  };
}

export function staleOrdersWhere(now: Date): Prisma.OrderWhereInput {
  return {
    status: { in: ORDER_ACTIVE_STATUSES },
    AND: [releasedScheduleCondition(now), staleActiveCondition(now)],
  };
}

/**
 * Avaliações que pedem resposta: nota até 3 ou com comentário, dos últimos 30 dias
 * e ainda sem resposta confirmada. Sem `scope`, as de todas as lojas.
 */
export async function findPendingReviews(db: Db, scope: StoreScope | null, now = new Date()) {
  const reviews = await db.orderReview.findMany({
    where: {
      ...(scope ? { tenantId: scope.tenantId, storeId: scope.storeId } : {}),
      createdAt: { gte: new Date(now.getTime() - PENDING_REVIEW_DAYS * 24 * HOUR) },
      OR: [{ rating: { lte: LOW_RATING } }, { comment: { not: null } }],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      tenantId: true,
      storeId: true,
      orderId: true,
      rating: true,
      comment: true,
      createdAt: true,
    },
  });
  const asking = reviews.filter(asksForReply);
  if (asking.length === 0) return [];
  const answered = new Set(
    (
      await db.auditLog.findMany({
        where: {
          storeId: { in: [...new Set(asking.map((review) => review.storeId))] },
          entity: REVIEW_REPLY_ENTITY,
          action: 'UPDATE',
          entityId: { in: asking.map((review) => review.orderId) },
        },
        select: { entityId: true },
      })
    ).map((mark) => mark.entityId),
  );
  return asking.filter((review) => !answered.has(review.orderId));
}

type GroupedOrderKind = 'LATE_ORDERS' | 'STALE_ORDERS';

const ORDER_NOTICES = {
  LATE_ORDERS: { where: lateOrdersWhere, copy: lateOrdersCopy },
  STALE_ORDERS: { where: staleOrdersWhere, copy: staleOrdersCopy },
};

interface Pending extends StoreScope {
  count: number;
}

/**
 * Um aviso por assunto na loja, sem tocar no celular. O número muda no mesmo aviso
 * sem marcá-lo como não lido; quem já leu volta a vê-lo como novo no dia seguinte,
 * enquanto houver pendência. Zerou, encerra para todos.
 */
async function syncGrouped(
  db: Db,
  kind: Extract<NotificationKind, GroupedOrderKind | 'REVIEWS_PENDING'>,
  storeIds: string[] | null,
  pendings: Pending[],
  copy: (count: number) => { title: string; body: string },
  now: Date,
): Promise<Set<string>> {
  const changed = new Set<string>();
  const open = await db.storeNotification.findMany({
    where: { kind, resolvedAt: null, ...(storeIds ? { storeId: { in: storeIds } } : {}) },
    select: { id: true, storeId: true, title: true, body: true },
  });
  const wanted = new Map(pendings.map((pending) => [pending.storeId, pending]));
  const current = new Map(open.map((row) => [row.storeId, row]));

  const over = open.filter((row) => !wanted.has(row.storeId));
  if (over.length > 0) {
    await db.storeNotification.updateMany({
      where: { id: { in: over.map((row) => row.id) }, resolvedAt: null },
      data: { resolvedAt: now, resolvedReason: 'done' },
    });
    for (const row of over) changed.add(row.storeId);
  }

  for (const pending of pendings) {
    const row = current.get(pending.storeId);
    const { title, body } = copy(pending.count);
    if (row) {
      if (row.title === title && row.body === body) continue;
      await db.storeNotification.updateMany({
        where: { id: row.id, resolvedAt: null },
        data: { title, body },
      });
      changed.add(pending.storeId);
      continue;
    }
    // A chave parte do último aviso encerrado: duas execuções juntas criam um só.
    const last = await db.storeNotification.findFirst({
      where: { storeId: pending.storeId, kind },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    const created = await db.storeNotification.createMany({
      data: {
        tenantId: pending.tenantId,
        storeId: pending.storeId,
        kind,
        dedupeKey: `${kind.toLowerCase()}:${last?.id ?? 'first'}`,
        title,
        body,
        occurredAt: now,
      },
      skipDuplicates: true,
    });
    if (created.count > 0) changed.add(pending.storeId);
  }

  const kept = open.filter((row) => wanted.has(row.storeId));
  if (kept.length > 0) {
    const expired = {
      notificationId: { in: kept.map((row) => row.id) },
      readAt: { lt: new Date(now.getTime() - REMIND_AFTER_MS) },
    };
    const again = await db.storeNotificationRead.findMany({
      where: expired,
      distinct: ['notificationId'],
      select: { notificationId: true },
    });
    if (again.length > 0) {
      await db.storeNotificationRead.deleteMany({ where: expired });
      const storeOf = new Map(kept.map((row) => [row.id, row.storeId]));
      for (const { notificationId } of again) changed.add(storeOf.get(notificationId)!);
    }
  }
  return changed;
}

/** `storeIds` nulo: todas as lojas, na varredura. */
export async function syncOrdersNotice(
  db: Db,
  kind: GroupedOrderKind,
  storeIds: string[] | null,
  now = new Date(),
) {
  const { where, copy } = ORDER_NOTICES[kind];
  if (storeIds?.length === 0) return new Set<string>();
  const groups = await db.order.groupBy({
    by: ['tenantId', 'storeId'],
    where: { ...where(now), ...(storeIds ? { storeId: { in: storeIds } } : {}) },
    _count: { _all: true },
  });
  return syncGrouped(
    db,
    kind,
    storeIds,
    groups.map(({ tenantId, storeId, _count }) => ({ tenantId, storeId, count: _count._all })),
    copy,
    now,
  );
}

export async function syncPendingReviewsNotice(db: Db, scope: StoreScope | null, now = new Date()) {
  const stores = new Map<string, Pending>();
  for (const { tenantId, storeId } of await findPendingReviews(db, scope, now)) {
    const entry = stores.get(storeId) ?? { tenantId, storeId, count: 0 };
    entry.count += 1;
    stores.set(storeId, entry);
  }
  return syncGrouped(
    db,
    'REVIEWS_PENDING',
    scope ? [scope.storeId] : null,
    [...stores.values()],
    pendingReviewsCopy,
    now,
  );
}

/** Depois de mexer em pedidos: só confere de novo a loja que já tem um dos avisos abertos. */
export async function refreshOrdersNotices(db: Db, orderIds: string[], now = new Date()) {
  if (orderIds.length === 0) return new Set<string>();
  const orders = await db.order.findMany({
    where: { id: { in: [...new Set(orderIds)] } },
    distinct: ['storeId'],
    select: { storeId: true },
  });
  const open = await db.storeNotification.findMany({
    where: {
      kind: { in: Object.keys(ORDER_NOTICES) },
      resolvedAt: null,
      storeId: { in: orders.map((order) => order.storeId) },
    },
    select: { kind: true, storeId: true },
  });
  const changed = new Set<string>();
  for (const kind of Object.keys(ORDER_NOTICES) as GroupedOrderKind[]) {
    const storeIds = open.filter((row) => row.kind === kind).map((row) => row.storeId);
    for (const storeId of await syncOrdersNotice(db, kind, storeIds, now)) changed.add(storeId);
  }
  return changed;
}
