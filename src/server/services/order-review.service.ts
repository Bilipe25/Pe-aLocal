import 'server-only';

import { Prisma } from '@prisma/client';
import { z } from 'zod';

import { getDb } from '@/server/database/client';
import { createAuditLog } from '@/server/repositories/audit-log.repository';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  PublicTokenExpiredError,
} from '@/server/errors';
import { findPendingReviews, REVIEW_REPLY_ENTITY } from '@/server/services/store-pendings.service';
import {
  notifyAfterCommit,
  syncReviewNotifications,
} from '@/server/services/store-notification-sources.service';

export const orderReviewInputSchema = z.object({
  rating: z.coerce
    .number()
    .int()
    .min(1, 'Escolha de 1 a 5 estrelas.')
    .max(5, 'Escolha de 1 a 5 estrelas.'),
  comment: z
    .string()
    .trim()
    .max(500, 'Use no máximo 500 caracteres.')
    .optional()
    .transform((value) => value || null),
});

export interface OrderReviewDto {
  rating: number;
  comment: string | null;
  createdAt: string;
}

function toDto(review: {
  rating: number;
  comment: string | null;
  createdAt: Date;
}): OrderReviewDto {
  return {
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt.toISOString(),
  };
}

/** Avaliação já feita para o pedido do link de acompanhamento, se houver. */
export async function getOrderReviewByPublicToken(
  publicToken: string,
  storeSlug: string,
): Promise<OrderReviewDto | null> {
  const review = await getDb().orderReview.findFirst({
    where: { order: { publicToken, store: { slug: storeSlug } } },
    select: { rating: true, comment: true, createdAt: true },
  });
  return review ? toDto(review) : null;
}

/**
 * Grava a avaliação do cliente. Só vale para pedido entregue/retirado, dentro
 * da validade do link de acompanhamento, e uma vez por pedido.
 */
export async function submitOrderReview(input: {
  publicToken: string;
  storeSlug: string;
  rating: number;
  comment: string | null;
  now?: Date;
}): Promise<OrderReviewDto> {
  const now = input.now ?? new Date();
  const order = await getDb().order.findFirst({
    where: { publicToken: input.publicToken, store: { slug: input.storeSlug } },
    select: {
      id: true,
      tenantId: true,
      storeId: true,
      status: true,
      publicTokenExpiresAt: true,
    },
  });
  if (!order) throw new NotFoundError('Pedido');
  if (order.publicTokenExpiresAt && order.publicTokenExpiresAt <= now) {
    throw new PublicTokenExpiredError();
  }
  if (order.status !== 'DELIVERED') {
    throw new BusinessRuleError('Você poderá avaliar quando o pedido for concluído.');
  }
  try {
    const review = await getDb().orderReview.create({
      data: {
        tenantId: order.tenantId,
        storeId: order.storeId,
        orderId: order.id,
        rating: input.rating,
        comment: input.comment,
      },
      select: { rating: true, comment: true, createdAt: true },
    });
    const { tenantId, storeId, id: orderId } = order;
    await notifyAfterCommit((db) => syncReviewNotifications(db, { tenantId, storeId, orderId }));
    return toDto(review);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictError('Este pedido já foi avaliado. Obrigado!');
    }
    throw error;
  }
}

/** Média e total das avaliações da loja nos últimos `days` dias (painel). */
export async function getStoreReviewSummary(
  tenantId: string,
  storeId: string,
  options: { days?: number; now?: Date; includeUncommented?: boolean } = {},
) {
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - (options.days ?? 30) * 24 * 60 * 60 * 1000);
  const [aggregate, recent] = await Promise.all([
    getDb().orderReview.aggregate({
      where: { tenantId, storeId, createdAt: { gte: since } },
      _avg: { rating: true },
      _count: { _all: true },
    }),
    getDb().orderReview.findMany({
      where: {
        tenantId,
        storeId,
        ...(options.includeUncommented ? {} : { comment: { not: null } }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
      select: {
        rating: true,
        comment: true,
        createdAt: true,
        order: { select: { id: true, orderNumber: true, customerName: true } },
      },
    }),
  ]);
  return {
    average: aggregate._avg.rating,
    count: aggregate._count._all,
    recent: recent.map((review) => ({
      ...toDto(review),
      orderId: review.order.id,
      orderNumber: review.order.orderNumber,
      customerName: review.order.customerName,
    })),
  };
}

/** O envio acontece fora do painel. A auditoria registra a confirmação do lojista. */
/** Sem `orderIds`, todas as respondidas da loja. */
async function confirmedReviewIds(tenantId: string, storeId: string, orderIds?: string[]) {
  if (orderIds?.length === 0) return new Set<string>();
  const marks = await getDb().auditLog.findMany({
    where: {
      tenantId,
      storeId,
      entity: REVIEW_REPLY_ENTITY,
      action: 'UPDATE',
      ...(orderIds ? { entityId: { in: orderIds } } : {}),
    },
    distinct: ['entityId'],
    select: { entityId: true },
  });
  return new Set(marks.flatMap(({ entityId }) => (entityId ? [entityId] : [])));
}

export async function getDashboardReviewSummary(tenantId: string, storeId: string) {
  const [summary, pending] = await Promise.all([
    getStoreReviewSummary(tenantId, storeId, { includeUncommented: true }),
    findPendingReviews(getDb(), { tenantId, storeId }),
  ]);
  const confirmed = await confirmedReviewIds(
    tenantId,
    storeId,
    summary.recent.map((review) => review.orderId),
  );
  return {
    ...summary,
    recent: summary.recent.map((review) => ({
      ...review,
      // O painel só precisa de como chamar a pessoa.
      customerName: review.customerName?.trim().split(/\s+/)[0] || null,
      answered: confirmed.has(review.orderId),
    })),
    unansweredCount: pending.length,
  };
}

export type ReviewFilter = 'all' | 'pending' | 'unanswered';

/** `pending`: as mesmas que contam em "Precisa de atenção" e no sininho. */
export async function listDashboardReviews(
  tenantId: string,
  storeId: string,
  page: number,
  filter: ReviewFilter,
) {
  const where: Prisma.OrderReviewWhereInput = { tenantId, storeId };
  if (filter === 'pending') {
    const pending = await findPendingReviews(getDb(), { tenantId, storeId });
    where.orderId = { in: pending.map((review) => review.orderId) };
  } else if (filter === 'unanswered') {
    where.orderId = { notIn: [...(await confirmedReviewIds(tenantId, storeId))] };
  }
  const [count, rows] = await Promise.all([
    getDb().orderReview.count({ where }),
    getDb().orderReview.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 20,
      skip: (page - 1) * 20,
      select: {
        rating: true,
        comment: true,
        createdAt: true,
        order: { select: { id: true, orderNumber: true, customerName: true } },
      },
    }),
  ]);
  const confirmed = await confirmedReviewIds(
    tenantId,
    storeId,
    rows.map((review) => review.order.id),
  );
  return {
    count,
    items: rows.map((review) => ({
      ...toDto(review),
      orderId: review.order.id,
      orderNumber: review.order.orderNumber,
      customerName: review.order.customerName,
      answered: confirmed.has(review.order.id),
    })),
  };
}

export async function confirmDashboardReviewReply(input: {
  tenantId: string;
  storeId: string;
  userId: string;
  orderId: string;
}) {
  const { tenantId, storeId, userId, orderId } = input;
  const review = await getDb().orderReview.findFirst({
    where: { tenantId, storeId, orderId },
    select: { id: true },
  });
  if (!review) throw new NotFoundError('Avaliação');
  const mark = await getDb().auditLog.findFirst({
    where: { tenantId, storeId, entity: REVIEW_REPLY_ENTITY, entityId: orderId, action: 'UPDATE' },
    select: { id: true },
  });
  if (!mark)
    await createAuditLog({
      tenantId,
      storeId,
      userId,
      entity: REVIEW_REPLY_ENTITY,
      entityId: orderId,
      action: 'UPDATE',
    });
  await notifyAfterCommit((db) => syncReviewNotifications(db, { tenantId, storeId, orderId }));
}
