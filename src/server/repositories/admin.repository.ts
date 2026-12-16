import type { AuditAction, Prisma, TenantStatus } from '@prisma/client';

import { getDb } from '@/server/database/client';

export interface AdminTenantListParams {
  query?: string;
  status?: TenantStatus;
  sort: 'newest' | 'name';
  page: number;
  pageSize: number;
}

export interface AdminAuditListParams {
  query?: string;
  action?: AuditAction;
  page: number;
  pageSize: number;
}

function auditWhere(
  params: Pick<AdminAuditListParams, 'query' | 'action'>,
): Prisma.AuditLogWhereInput {
  return {
    ...(params.action ? { action: params.action } : {}),
    ...(params.query
      ? {
          OR: [
            { entity: { contains: params.query, mode: 'insensitive' } },
            { entityId: { contains: params.query, mode: 'insensitive' } },
            { tenant: { is: { name: { contains: params.query, mode: 'insensitive' } } } },
            { store: { is: { name: { contains: params.query, mode: 'insensitive' } } } },
            { store: { is: { slug: { contains: params.query, mode: 'insensitive' } } } },
            { user: { is: { name: { contains: params.query, mode: 'insensitive' } } } },
            { user: { is: { email: { contains: params.query, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };
}

export async function listAuditLogsForAdmin(params: AdminAuditListParams) {
  const db = getDb();
  const where = auditWhere(params);
  const total = await db.auditLog.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / params.pageSize));
  const page = Math.min(params.page, pageCount);
  const logs = await db.auditLog.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * params.pageSize,
    take: params.pageSize,
    include: {
      tenant: { select: { id: true, name: true } },
      store: { select: { id: true, name: true, slug: true } },
      user: { select: { id: true, name: true, email: true } },
    },
  });
  return {
    logs,
    total,
    page,
    pageSize: params.pageSize,
    pageCount,
  };
}

/** Contagens independentes. Um pagamento não depende de ter um pedido entregue. */
export async function countTrialOutcomes(now = new Date()) {
  const db = getDb();
  const since = new Date(now.getTime() - 90 * 86400000);
  const trials = { createdAt: { gte: since, lte: now }, trialEndsAt: { not: null } };
  const ended = { ...trials, trialEndsAt: { lte: now } };
  const paid = { lastPaymentAt: { not: null } };
  const [started, delivered, paying, finished, converted] = await Promise.all([
    db.storeSubscription.count({ where: trials }),
    db.storeSubscription.count({
      where: { ...trials, store: { orders: { some: { status: 'DELIVERED' } } } },
    }),
    db.storeSubscription.count({ where: { ...trials, ...paid } }),
    db.storeSubscription.count({ where: ended }),
    db.storeSubscription.count({ where: { ...ended, ...paid } }),
  ]);
  return { started, delivered, paying, finished, converted };
}

export async function getPlatformOverview(auditParams: AdminAuditListParams) {
  const db = getDb();
  const [totalTenants, activeTenants, suspendedTenants, totalUsers, tenants, audit, trials] =
    await Promise.all([
      db.tenant.count(),
      db.tenant.count({ where: { status: 'ACTIVE' } }),
      db.tenant.count({ where: { status: 'SUSPENDED' } }),
      db.user.count(),
      db.tenant.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: {
          _count: { select: { members: true, stores: true } },
        },
      }),
      listAuditLogsForAdmin(auditParams),
      countTrialOutcomes().catch((error) => {
        console.error(
          '[ADMIN_TRIAL_METRICS_FAILED]',
          error instanceof Error ? error.name : 'unknown',
        );
        return null;
      }),
    ]);

  return {
    metrics: { totalTenants, activeTenants, suspendedTenants, totalUsers },
    tenants,
    audit,
    trials,
  };
}

export async function listTenantsForAdmin(params: AdminTenantListParams) {
  const db = getDb();
  const where: Prisma.TenantWhereInput = {
    ...(params.status ? { status: params.status } : {}),
    ...(params.query
      ? {
          OR: [
            { name: { contains: params.query, mode: 'insensitive' } },
            { stores: { some: { name: { contains: params.query, mode: 'insensitive' } } } },
            { stores: { some: { slug: { contains: params.query, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };
  const orderBy: Prisma.TenantOrderByWithRelationInput[] =
    params.sort === 'name'
      ? [{ name: 'asc' }, { id: 'asc' }]
      : [{ createdAt: 'desc' }, { id: 'desc' }];
  const [total, tenants] = await Promise.all([
    db.tenant.count({ where }),
    db.tenant.findMany({
      where,
      orderBy,
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
      include: {
        _count: { select: { members: true, stores: true } },
        stores: { select: { entitlement: true }, orderBy: { createdAt: 'asc' } },
      },
    }),
  ]);
  return {
    total,
    tenants,
    page: params.page,
    pageSize: params.pageSize,
    pageCount: Math.max(1, Math.ceil(total / params.pageSize)),
  };
}

export async function getTenantSupportDetails(tenantId: string) {
  return getDb().tenant.findUnique({
    where: { id: tenantId },
    include: {
      stores: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          isActive: true,
          createdAt: true,
          entitlement: true,
          subscription: {
            select: {
              planKey: true,
              monthlyPriceCents: true,
              trialEndsAt: true,
              paidThrough: true,
              lastPaymentAt: true,
            },
          },
        },
      },
      members: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          role: true,
          isActive: true,
          createdAt: true,
          user: {
            select: { id: true, name: true, email: true, isActive: true, platformRole: true },
          },
        },
      },
    },
  });
}

/** Movimento recente de pedidos por loja, para a visão de suporte. */
export async function getTenantStoresOrderActivity(tenantId: string, since: Date) {
  const db = getDb();
  const [recent, latest] = await Promise.all([
    db.order.groupBy({
      by: ['storeId'],
      where: { tenantId, createdAt: { gte: since } },
      _count: { _all: true },
    }),
    db.order.groupBy({
      by: ['storeId'],
      where: { tenantId },
      _max: { createdAt: true },
    }),
  ]);
  return new Map(
    latest.map((row) => [
      row.storeId,
      {
        lastOrderAt: row._max.createdAt,
        recentOrderCount: recent.find((item) => item.storeId === row.storeId)?._count._all ?? 0,
      },
    ]),
  );
}
