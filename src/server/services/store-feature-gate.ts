import 'server-only';

import { unavailableEntitlementFields } from '@/domain/entitlements/availability';
import { detectStorePlan, storePlanLabel } from '@/domain/entitlements/plans';
import {
  STORE_FEATURE_DEFINITIONS,
  isCustomerListIncluded,
  isStoreFeatureAvailable,
  type StoreFeatureKey,
} from '@/domain/entitlements/store-features';
import { getDb } from '@/server/database/client';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { getEntitlementEnvironmentAvailability } from '@/server/services/entitlement-availability';
import { getActiveStoreContext } from '@/server/services/store-context.service';

/**
 * Diz se a loja ativa tem o recurso no plano. Páginas usam isso antes de
 * carregar dados, para mostrar a tela "não está no plano" em vez de erro.
 * Sem loja ativa, devolve `true` e deixa a própria página decidir.
 */
export async function isActiveStoreFeatureIncluded(feature: StoreFeatureKey): Promise<boolean> {
  const context = await getActiveStoreContext();
  if (!context) return true;
  return isStoreFeatureAvailable(context.store.entitlement ?? {}, feature);
}

/** Lista de Clientes da loja ativa (ver `isCustomerListIncluded`). */
export async function isActiveStoreCustomerListIncluded(): Promise<boolean> {
  const context = await getActiveStoreContext();
  if (!context) return true;
  return isCustomerListIncluded(context.store.entitlement ?? {});
}

const ALWAYS_INCLUDED = [
  'Cardápio online e pedidos para entrega e retirada',
  'Imprimir a comanda pelo botão do pedido',
  'Cupons de desconto',
  'Área de entrega por regiões',
  'Agendamento de pedidos',
  'Notificações de pedido ao cliente',
] as const;

/** Resumo do plano da loja ativa para o lojista: o que tem e o que não tem. */
export async function getActiveStorePlanOverview() {
  const context = await getActiveStoreContext();
  if (!context) return null;
  const entitlement = await getDb().storeEntitlement.findFirst({
    where: { tenantId: context.session.tenantId, storeId: context.store.id },
    select: {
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
    },
  });
  const availability = getEntitlementEnvironmentAvailability();
  const comingSoonOnPlatform: Partial<Record<StoreFeatureKey, boolean>> = {
    onlinePayments: !availability.onlinePayments.available,
    consumerIdentity: !availability.consumerIdentity.available,
  };

  return {
    tenantId: context.session.tenantId,
    storeId: context.store.id,
    storeName: context.store.name,
    /** Atendentes não veem plano nem valores. */
    canViewPlan: hasTenantPermission(context.session, Permission.VIEW_STORE_PLAN),
    /** Só o proprietário pode pedir a troca de plano. */
    canChangePlan: context.session.tenantRole === 'OWNER',
    planLabel: storePlanLabel(entitlement, unavailableEntitlementFields(availability)),
    /** Plano reconhecido pelos recursos, ou `null` se personalizado. */
    planKey: entitlement
      ? detectStorePlan(entitlement, unavailableEntitlementFields(availability))
      : null,
    alwaysIncluded: ALWAYS_INCLUDED,
    features: Object.values(STORE_FEATURE_DEFINITIONS)
      .filter((definition) => definition.implementationStatus === 'AVAILABLE')
      .map((definition) => ({
        key: definition.key,
        label: definition.label,
        description: definition.description,
        included: entitlement ? isStoreFeatureAvailable(entitlement, definition.key) : false,
        comingSoonOnPlatform: comingSoonOnPlatform[definition.key] === true,
      })),
    branding: entitlement
      ? [
          { label: 'Domínio próprio', included: entitlement.customDomainEnabled },
          {
            label: 'Sem a marca PedidoLocal',
            included: entitlement.platformBrandingRemovalEnabled,
          },
          {
            label: 'Banners com data de início e fim',
            included: entitlement.scheduledBannersEnabled,
          },
        ]
      : [],
    limits: entitlement
      ? {
          maxAssetCount: entitlement.maxAssetCount,
          maxAssetStorageMb: Math.round(entitlement.maxAssetStorageBytes / 1024 / 1024),
          maxBanners: entitlement.maxBanners,
        }
      : null,
  };
}
