import 'server-only';

import { requireSuperAdminStoreAccess } from '@/server/auth';
import { getDb } from '@/server/database/client';
import * as auditRepo from '@/server/repositories/audit-log.repository';

export async function getAdminDayClosing(tenantId: string, storeId: string) {
  await requireSuperAdminStoreAccess(tenantId, storeId);
  const settings = await getDb().storeClosingSettings.findUnique({ where: { storeId } });
  return settings?.enabled ?? false;
}

/**
 * Liga a partir de hoje: os dias anteriores seguem só nos relatórios. Desligar esconde
 * as telas e não apaga nada.
 */
export async function setDayClosingEnabled(tenantId: string, storeId: string, enabled: boolean) {
  const { session } = await requireSuperAdminStoreAccess(tenantId, storeId);
  await getDb().$transaction(async (tx) => {
    const current = await tx.storeClosingSettings.findUnique({ where: { storeId } });
    if ((current?.enabled ?? false) === enabled) return;
    const data = { enabled, ...(enabled ? { enabledAt: new Date() } : {}) };
    await tx.storeClosingSettings.upsert({
      where: { storeId },
      create: { storeId, tenantId, ...data },
      update: data,
    });
    await auditRepo.createAuditLog(
      {
        tenantId,
        storeId,
        userId: session.userId,
        action: 'UPDATE',
        entity: 'Store',
        entityId: storeId,
        metadata: { section: 'day-closing', enabled },
      },
      tx,
    );
  });
}
