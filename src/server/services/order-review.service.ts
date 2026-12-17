import 'server-only';

import { Prisma } from '@prisma/client';
import { z } from 'zod';

import { getDb } from '@/server/database/client';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  PublicTokenExpiredError,
} from '@/server/errors';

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
  options: { days?: number; now?: Date } = {},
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
      where: { tenantId, storeId, comment: { not: null } },
      orderBy: { createdAt: 'desc' },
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
