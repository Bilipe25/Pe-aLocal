import type { Prisma } from '@prisma/client';

import { getDb } from '@/server/database/client';

export const couponAdminSelect = {
  id: true,
  tenantId: true,
  storeId: true,
  code: true,
  type: true,
  value: true,
  minOrderValue: true,
  maxDiscount: true,
  maxUsages: true,
  maxUsesPerCustomer: true,
  usageCount: true,
  isActive: true,
  startsAt: true,
  expiresAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CouponSelect;

const scopedCouponSelect = {
  ...couponAdminSelect,
  _count: { select: { usages: true } },
} satisfies Prisma.CouponSelect;

export type CouponAdminRecord = Prisma.CouponGetPayload<{
  select: typeof couponAdminSelect;
}>;

type CouponClient = Pick<Prisma.TransactionClient, 'coupon'>;

export type CouponListStatus = 'ALL' | 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'SOLD_OUT' | 'INACTIVE';

export interface CouponListFilter {
  status?: CouponListStatus;
  search?: string;
  now?: Date;
}

/** Mesmas regras do selo de status da lista. */
function couponFilterWhere(
  tenantId: string,
  storeId: string,
  filter: CouponListFilter = {},
): Prisma.CouponWhereInput {
  const now = filter.now ?? new Date();
  const soldOut: Prisma.CouponWhereInput = {
    maxUsages: { not: null },
    usageCount: { gte: getDb().coupon.fields.maxUsages },
  };
  const where: Prisma.CouponWhereInput = {
    tenantId,
    storeId,
    ...(filter.search ? { code: { contains: filter.search, mode: 'insensitive' } } : {}),
  };
  switch (filter.status) {
    case 'INACTIVE':
      return { ...where, isActive: false };
    case 'SOLD_OUT':
      return { ...where, isActive: true, ...soldOut };
    case 'EXPIRED':
      return { ...where, isActive: true, NOT: soldOut, expiresAt: { lte: now } };
    case 'SCHEDULED':
      return {
        ...where,
        isActive: true,
        NOT: soldOut,
        startsAt: { gt: now },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      };
    case 'ACTIVE':
      return {
        ...where,
        isActive: true,
        NOT: soldOut,
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        ],
      };
    default:
      return where;
  }
}

/** Pedidos e desconto dado por cupom (usos confirmados). */
export async function summarizeScopedCouponUsage(
  tenantId: string,
  storeId: string,
  couponIds: string[],
) {
  if (couponIds.length === 0) return new Map<string, { orderCount: number; discount: number }>();
  const rows = await getDb().couponUsage.groupBy({
    by: ['couponId'],
    where: { couponId: { in: couponIds }, coupon: { tenantId, storeId } },
    _count: { _all: true },
    _sum: { discount: true },
  });
  return new Map(
    rows.map((row) => [
      row.couponId,
      { orderCount: row._count._all, discount: row._sum.discount ?? 0 },
    ]),
  );
}

export function listScopedCoupons(
  tenantId: string,
  storeId: string,
  options: { skip: number; take: number },
  filter?: CouponListFilter,
) {
  return getDb().coupon.findMany({
    where: couponFilterWhere(tenantId, storeId, filter),
    orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    skip: options.skip,
    take: options.take,
    select: couponAdminSelect,
  });
}

export function countScopedCoupons(tenantId: string, storeId: string, filter?: CouponListFilter) {
  return getDb().coupon.count({ where: couponFilterWhere(tenantId, storeId, filter) });
}

export function findScopedCoupon(
  client: CouponClient,
  tenantId: string,
  storeId: string,
  couponId: string,
) {
  return client.coupon.findFirst({
    where: { id: couponId, tenantId, storeId },
    select: scopedCouponSelect,
  });
}

export function findScopedCouponByCode(
  client: CouponClient,
  tenantId: string,
  storeId: string,
  code: string,
  excludeCouponId?: string,
) {
  return client.coupon.findFirst({
    where: {
      tenantId,
      storeId,
      code: { equals: code, mode: 'insensitive' },
      ...(excludeCouponId ? { id: { not: excludeCouponId } } : {}),
    },
    select: { id: true },
  });
}

export function createScopedCoupon(client: CouponClient, data: Prisma.CouponUncheckedCreateInput) {
  return client.coupon.create({
    data,
    select: couponAdminSelect,
  });
}

export function updateScopedCoupon(
  client: CouponClient,
  couponId: string,
  data: Prisma.CouponUncheckedUpdateInput,
) {
  return client.coupon.update({
    where: { id: couponId },
    data,
    select: couponAdminSelect,
  });
}

export function deleteScopedCoupon(client: CouponClient, couponId: string) {
  return client.coupon.delete({
    where: { id: couponId },
    select: { id: true },
  });
}
