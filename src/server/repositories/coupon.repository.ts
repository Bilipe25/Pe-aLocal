import { Prisma } from '@prisma/client';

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

export interface CouponUsageResults {
  orderCount: number;
  discount: number;
  /** Soma do total pago nos pedidos que usaram o cupom (sem cancelados). */
  revenue: number;
}

/** Pedidos, desconto dado e receita por cupom (usos confirmados, sem cancelados). */
export async function summarizeScopedCouponUsage(
  tenantId: string,
  storeId: string,
  couponIds: string[],
) {
  if (couponIds.length === 0) return new Map<string, CouponUsageResults>();
  const rows = await getDb().$queryRaw<
    Array<{ couponId: string; orderCount: bigint; discount: bigint | null; revenue: bigint | null }>
  >`
    SELECT cu."couponId" AS "couponId",
           COUNT(*) AS "orderCount",
           SUM(cu."discount") AS "discount",
           SUM(o."total") AS "revenue"
    FROM "coupon_usages" cu
    JOIN "coupons" c ON c."id" = cu."couponId"
    JOIN "orders" o ON o."id" = cu."orderId"
    WHERE c."tenantId" = ${tenantId}
      AND c."storeId" = ${storeId}
      AND o."tenantId" = ${tenantId}
      AND o."storeId" = ${storeId}
      AND o."status" <> 'CANCELLED'
      AND cu."couponId" IN (${Prisma.join(couponIds)})
    GROUP BY cu."couponId"
  `;
  return new Map<string, CouponUsageResults>(
    rows.map((row) => [
      row.couponId,
      {
        orderCount: Number(row.orderCount),
        discount: Number(row.discount ?? 0),
        revenue: Number(row.revenue ?? 0),
      },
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
