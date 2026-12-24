import 'server-only';

import { tableServiceSettingsSchema, type TableServiceSettingsInput } from '@/schemas/table-bill';
import { requireTenantStoreAccess } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { ValidationError } from '@/server/errors';
import { hasTenantPermission, Permission } from '@/server/permissions';
import * as auditRepo from '@/server/repositories/audit-log.repository';

const settingsSelect = {
  waiterCanReceivePayments: true,
  serviceFeeEnabled: true,
  serviceFeeBasisPoints: true,
} as const;

const DEFAULT_SETTINGS: TableServiceSettingsInput = {
  waiterCanReceivePayments: false,
  serviceFeeEnabled: false,
  serviceFeeBasisPoints: 1_000,
};

export async function getTableServiceSettings(storeId: string) {
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.VIEW_PAYMENT_SETTINGS,
  );
  const [settings, entitlement] = await Promise.all([
    getDb().storeSettings.findUnique({ where: { storeId: store.id }, select: settingsSelect }),
    getDb().storeEntitlement.findFirst({
      where: { storeId: store.id, tenantId: session.tenantId },
      select: { posEnabled: true, dineInQrEnabled: true },
    }),
  ]);
  return {
    settings: settings ?? DEFAULT_SETTINGS,
    included: Boolean(entitlement?.posEnabled && entitlement.dineInQrEnabled),
    canEdit: hasTenantPermission(session, Permission.EDIT_PAYMENT_SETTINGS),
  };
}

export async function saveTableServiceSettings(storeId: string, rawInput: unknown) {
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.EDIT_PAYMENT_SETTINGS,
  );
  const parsed = tableServiceSettingsSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Os dados do atendimento são inválidos.',
    );
  }
  return getDb().$transaction(async (tx) => {
    const previous = await tx.storeSettings.findUnique({
      where: { storeId: store.id },
      select: settingsSelect,
    });
    const saved = await tx.storeSettings.upsert({
      where: { storeId: store.id },
      update: parsed.data,
      create: { storeId: store.id, ...parsed.data },
      select: settingsSelect,
    });
    await auditRepo.createAuditLog(
      {
        tenantId: session.tenantId,
        storeId: store.id,
        userId: session.userId,
        action: 'UPDATE',
        entity: 'Store',
        entityId: store.id,
        metadata: { section: 'table-service', previous: previous ?? DEFAULT_SETTINGS, next: saved },
      },
      tx,
    );
    return saved;
  });
}
