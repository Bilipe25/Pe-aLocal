import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  orderFindFirst: vi.fn(),
  reviewCreate: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/database/client', () => ({
  getDb: () => ({
    order: { findFirst: mocks.orderFindFirst },
    orderReview: { create: mocks.reviewCreate },
  }),
}));

import { orderReviewInputSchema, submitOrderReview } from '@/server/services/order-review.service';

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
