import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  orderFindFirst: vi.fn(),
  reviewCreate: vi.fn(),
  reviewFindFirst: vi.fn(),
  reviewFindMany: vi.fn(),
  reviewAggregate: vi.fn(),
  reviewCount: vi.fn(),
  auditFindFirst: vi.fn(),
  auditFindMany: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/database/client', () => ({
  getDb: () => ({
    order: { findFirst: mocks.orderFindFirst },
    orderReview: {
      create: mocks.reviewCreate,
      findFirst: mocks.reviewFindFirst,
      findMany: mocks.reviewFindMany,
      aggregate: mocks.reviewAggregate,
      count: mocks.reviewCount,
    },
    auditLog: {
      findFirst: mocks.auditFindFirst,
      findMany: mocks.auditFindMany,
      create: mocks.auditCreate,
    },
  }),
}));

import {
  confirmDashboardReviewReply,
  getDashboardReviewSummary,
  orderReviewInputSchema,
  submitOrderReview,
} from '@/server/services/order-review.service';

const now = new Date('2026-12-16T12:00:00.000Z');
const deliveredOrder = {
  id: 'order-1',
  tenantId: 'tenant-1',
  storeId: 'store-1',
  status: 'DELIVERED',
  publicTokenExpiresAt: new Date('2026-12-30T00:00:00.000Z'),
};

describe('avaliação do pedido', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.reviewCreate.mockImplementation(async ({ data }) => ({
      rating: data.rating,
      comment: data.comment,
      createdAt: now,
    }));
  });

  it('registra a confirmação do lojista e exclui a avaliação das pendências da loja', async () => {
    mocks.reviewFindFirst.mockResolvedValue({ id: 'review-1' });
    mocks.auditFindFirst.mockResolvedValue(null);
    const input = {
      tenantId: 'tenant-1',
      storeId: 'store-1',
      userId: 'owner-1',
      orderId: 'order-1',
    };
    await confirmDashboardReviewReply(input);
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: input.tenantId,
        storeId: input.storeId,
        action: 'UPDATE',
        entity: 'OrderReviewReply',
        entityId: input.orderId,
      }),
    });
    mocks.auditFindFirst.mockResolvedValue({ id: 'mark-1' });
    await confirmDashboardReviewReply(input);
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);

    mocks.reviewAggregate.mockResolvedValue({ _avg: { rating: 5 }, _count: { _all: 1 } });
    mocks.reviewFindMany.mockResolvedValue([
      {
        rating: 5,
        comment: 'Ótimo',
        createdAt: now,
        order: { id: input.orderId, orderNumber: 1, customerName: 'Cliente' },
      },
    ]);
    mocks.auditFindMany.mockResolvedValue([{ entityId: input.orderId }]);
    mocks.reviewCount.mockResolvedValue(0);
    mocks.reviewFindFirst.mockResolvedValue(null);
    const summary = await getDashboardReviewSummary(input.tenantId, input.storeId);
    expect(summary.unansweredCount).toBe(0);
    expect(summary.recent[0].answered).toBe(true);
    expect(mocks.reviewCount).toHaveBeenCalledWith({
      where: {
        tenantId: input.tenantId,
        storeId: input.storeId,
        orderId: { notIn: [input.orderId] },
      },
    });
  });

  it('aceita de 1 a 5 estrelas e comentário opcional', () => {
    expect(orderReviewInputSchema.safeParse({ rating: 5 }).data).toEqual({
      rating: 5,
      comment: null,
    });
    expect(orderReviewInputSchema.safeParse({ rating: 0 }).success).toBe(false);
    expect(orderReviewInputSchema.safeParse({ rating: 6 }).success).toBe(false);
    expect(orderReviewInputSchema.safeParse({ rating: 3, comment: '  ' }).data?.comment).toBeNull();
  });

  it('grava a avaliação de um pedido entregue, vinculada à loja do pedido', async () => {
    mocks.orderFindFirst.mockResolvedValue(deliveredOrder);
    const review = await submitOrderReview({
      publicToken: 'token',
      storeSlug: 'loja',
      rating: 4,
      comment: 'Chegou quentinha',
      now,
    });
    expect(review).toEqual({
      rating: 4,
      comment: 'Chegou quentinha',
      createdAt: now.toISOString(),
    });
    expect(mocks.reviewCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          tenantId: 'tenant-1',
          storeId: 'store-1',
          orderId: 'order-1',
          rating: 4,
          comment: 'Chegou quentinha',
        },
      }),
    );
  });

  it('recusa pedido não concluído, link vencido e segunda avaliação', async () => {
    mocks.orderFindFirst.mockResolvedValue({ ...deliveredOrder, status: 'PREPARING' });
    await expect(
      submitOrderReview({ publicToken: 't', storeSlug: 'loja', rating: 5, comment: null, now }),
    ).rejects.toMatchObject({ statusCode: 422 });

    mocks.orderFindFirst.mockResolvedValue({
      ...deliveredOrder,
      publicTokenExpiresAt: new Date('2026-12-01T00:00:00.000Z'),
    });
    await expect(
      submitOrderReview({ publicToken: 't', storeSlug: 'loja', rating: 5, comment: null, now }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/EXPIRED/) });

    mocks.orderFindFirst.mockResolvedValue(deliveredOrder);
    mocks.reviewCreate.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicado', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(
      submitOrderReview({ publicToken: 't', storeSlug: 'loja', rating: 5, comment: null, now }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});
