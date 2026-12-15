import { Prisma } from '@prisma/client';

import { STORE_PLANS } from '@/domain/entitlements/plans';
import { getDb } from '@/server/database/client';

/** Recursos de uma loja sem plano escolhido: o plano Essencial (fonte única). */
export const DEFAULT_STORE_ENTITLEMENT = {
  ...STORE_PLANS.ESSENTIAL.entitlement,
  operationalSlaEnabledAt: null,
};

export const entitlementSelect = {
  id: true,
  tenantId: true,
  storeId: true,
  maxAssetCount: true,
  maxAssetStorageBytes: true,
  maxBanners: true,
  allowedLayoutTemplates: true,
  allowedVisualPresets: true,
  advancedTypographyEnabled: true,
  customDomainEnabled: true,
  platformBrandingRemovalEnabled: true,
  scheduledBannersEnabled: true,
  onlinePaymentsEnabled: true,
  operationalSlaEnabled: true,
  operationalSlaEnabledAt: true,
  kdsEnabled: true,
  advancedReportsEnabled: true,
  orderPrintingEnabled: true,
  dineInQrEnabled: true,
  combosPromotionsEnabled: true,
  posEnabled: true,
  consumerIdentityEnabled: true,
  consumerConvenienceV2Enabled: true,
  loyaltyEnabled: true,
  loyaltyAdvancedRewardsEnabled: true,
  customerRelationshipEnabled: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.StoreEntitlementSelect;

export function ensureStoreEntitlement(tenantId: string, storeId: string) {
  return getDb().storeEntitlement.upsert({
    where: { storeId },
    create: { tenantId, storeId, ...DEFAULT_STORE_ENTITLEMENT },
    update: {},
    select: entitlementSelect,
  });
}

export async function lockStoreEntitlement(
  tx: Prisma.TransactionClient,
  tenantId: string,
  storeId: string,
) {
  const rows = await tx.$queryRaw<
    {
      id: string;
      maxAssetCount: number;
      maxAssetStorageBytes: number;
      maxBanners: number;
      scheduledBannersEnabled: boolean;
      onlinePaymentsEnabled: boolean;
      operationalSlaEnabled: boolean;
      operationalSlaEnabledAt: Date | null;
      kdsEnabled: boolean;
      advancedReportsEnabled: boolean;
      orderPrintingEnabled: boolean;
      dineInQrEnabled: boolean;
      combosPromotionsEnabled: boolean;
      posEnabled: boolean;
      consumerIdentityEnabled: boolean;
      consumerConvenienceV2Enabled: boolean;
      loyaltyEnabled: boolean;
      loyaltyAdvancedRewardsEnabled: boolean;
      customerRelationshipEnabled: boolean;
    }[]
  >(Prisma.sql`
    SELECT
      "id",
      "maxAssetCount",
      "maxAssetStorageBytes",
      "maxBanners",
      "scheduledBannersEnabled",
      "onlinePaymentsEnabled",
      "operationalSlaEnabled",
      "operationalSlaEnabledAt",
      "kdsEnabled",
      "advancedReportsEnabled",
      "orderPrintingEnabled",
      "dineInQrEnabled",
      "combosPromotionsEnabled",
      "posEnabled"
      ,"consumerIdentityEnabled"
      ,"consumerConvenienceV2Enabled"
      ,"loyaltyEnabled"
      ,"loyaltyAdvancedRewardsEnabled"
      ,"customerRelationshipEnabled"
    FROM "store_entitlements"
    WHERE "tenantId" = ${tenantId} AND "storeId" = ${storeId}
    FOR UPDATE
  `);
  return rows[0] ?? null;
}
