import { AuditAction, type TenantStatus } from '@prisma/client';

import { requireSuperAdmin, requireSuperAdminStoreAccess } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { NotFoundError, ValidationError } from '@/server/errors';
import * as adminRepo from '@/server/repositories/admin.repository';
import { getStoreAvailabilityStateForTenant } from '@/server/services/store-availability.service';

export interface AdminAuditFilters {
  query?: string;
  action?: string;
  page?: string | number;
}

function normalizeAuditFilters(filters: AdminAuditFilters = {}) {
  const query = filters.query?.trim().slice(0, 120) || undefined;
  const action = Object.values(AuditAction).includes(filters.action as AuditAction)
    ? (filters.action as AuditAction)
    : undefined;
  const parsedPage = Number(filters.page);
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  return { query, action, page };
}

export async function getAdminDashboardData(filters: AdminAuditFilters = {}) {
  await requireSuperAdmin();
  return adminRepo.getPlatformOverview({ ...normalizeAuditFilters(filters), pageSize: 25 });
}

/** Máximo de eventos por arquivo CSV; o painel avisa quando o filtro passa disso. */
export const AUDIT_EXPORT_LIMIT = 1000;

export async function getAdminAuditExportData(filters: AdminAuditFilters = {}) {
  await requireSuperAdmin();
  return adminRepo.listAuditLogsForAdmin({
    ...normalizeAuditFilters(filters),
    page: 1,
    pageSize: AUDIT_EXPORT_LIMIT,
  });
}

const RECENT_ORDER_WINDOW_DAYS = 30;

export async function getAdminTenantDetails(tenantId: string) {
  await requireSuperAdmin();
  if (!tenantId) throw new ValidationError('Tenant inválido.');
  const tenant = await adminRepo.getTenantSupportDetails(tenantId);
  if (!tenant) return null;

  const since = new Date(Date.now() - RECENT_ORDER_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const [activity, health] = await Promise.all([
    adminRepo.getTenantStoresOrderActivity(tenantId, since),
    Promise.all(
      tenant.stores.map(async (store) => {
        try {
          const { availability, readiness } = await getStoreAvailabilityStateForTenant(
            tenantId,
            store.id,
          );
          return { availability, blockers: readiness.blockers };
        } catch (error) {
          console.error('[ADMIN_STORE_HEALTH_FAILED]', { storeId: store.id, error });
          return null;
        }
      }),
    ),
  ]);

  return {
    ...tenant,
    recentOrderWindowDays: RECENT_ORDER_WINDOW_DAYS,
    stores: tenant.stores.map((store, index) => ({
      ...store,
      health: health[index],
      activity: activity.get(store.id) ?? { lastOrderAt: null, recentOrderCount: 0 },
    })),
  };
}

export interface AdminTenantFilters {
  query?: string;
  status?: string;
  sort?: string;
  page?: string | number;
}

export async function getAdminTenantsData(filters: AdminTenantFilters = {}) {
  await requireSuperAdmin();
  const query = filters.query?.trim().slice(0, 120) || undefined;
  const status = ['ACTIVE', 'SUSPENDED', 'PENDING'].includes(filters.status ?? '')
    ? (filters.status as TenantStatus)
    : undefined;
  const sort = filters.sort === 'name' ? 'name' : 'newest';
  const parsedPage = Number(filters.page);
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  return adminRepo.listTenantsForAdmin({ query, status, sort, page, pageSize: 20 });
}

export async function getAdminStoreContext(tenantId: string, storeId: string) {
  const { store } = await requireSuperAdminStoreAccess(tenantId, storeId);
  return store;
}

export async function changeTenantStatus(
  tenantId: string,
  nextStatus: Extract<TenantStatus, 'ACTIVE' | 'SUSPENDED'>,
) {
  const session = await requireSuperAdmin();
  if (!tenantId || !['ACTIVE', 'SUSPENDED'].includes(nextStatus)) {
    throw new ValidationError('Status de tenant inválido.');
  }

  return getDb().$transaction(async (tx) => {
    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, status: true, stores: { select: { id: true, slug: true } } },
    });
    if (!tenant) throw new NotFoundError('Tenant', tenantId);
    if (tenant.status === nextStatus) return tenant;

    const updated = await tx.tenant.update({
      where: { id: tenantId },
      data: { status: nextStatus },
      select: { id: true, name: true, status: true, stores: { select: { id: true, slug: true } } },
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        userId: session.userId,
        action: nextStatus === 'ACTIVE' ? 'TENANT_ACTIVATED' : 'TENANT_SUSPENDED',
        entity: 'Tenant',
        entityId: tenantId,
        metadata: {
          previousStatus: tenant.status,
          nextStatus,
        },
      },
    });

    return updated;
  });
}
