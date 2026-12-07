import { LAYOUT_TEMPLATES, VISUAL_PRESETS } from '@/schemas/customization';
import type { ParsedStoreEntitlementInput } from '@/schemas/store-entitlement';

// =============================================================================
// Planos da plataforma
// =============================================================================
//
// Um plano é um pacote pronto de recursos e limites. O que vale para a loja
// continua sendo o registro de `StoreEntitlement`: o plano só preenche esses
// campos de uma vez e é reconhecido de volta quando eles coincidem. Ajustes
// finos depois disso deixam a loja como "Personalizado".

export type StorePlanKey = 'ESSENTIAL' | 'PROFESSIONAL' | 'COMPLETE';

export type StorePlanEntitlement = ParsedStoreEntitlementInput;

const ALL_LAYOUTS = [...LAYOUT_TEMPLATES];
const ALL_PRESETS = [...VISUAL_PRESETS];

const ESSENTIAL: StorePlanEntitlement = {
  maxAssetCount: 25,
  maxAssetStorageBytes: 50 * 1024 * 1024,
  maxBanners: 5,
  allowedLayoutTemplates: ALL_LAYOUTS,
  allowedVisualPresets: ALL_PRESETS,
  advancedTypographyEnabled: true,
  customDomainEnabled: false,
  platformBrandingRemovalEnabled: false,
  scheduledBannersEnabled: false,
  onlinePaymentsEnabled: false,
  operationalSlaEnabled: false,
  kdsEnabled: false,
  advancedReportsEnabled: false,
  orderPrintingEnabled: false,
  dineInQrEnabled: false,
  combosPromotionsEnabled: false,
  posEnabled: false,
  consumerIdentityEnabled: false,
  consumerConvenienceV2Enabled: false,
  loyaltyEnabled: false,
  loyaltyAdvancedRewardsEnabled: false,
  customerRelationshipEnabled: false,
};

const PROFESSIONAL: StorePlanEntitlement = {
  ...ESSENTIAL,
  maxAssetCount: 60,
  maxAssetStorageBytes: 150 * 1024 * 1024,
  maxBanners: 10,
  scheduledBannersEnabled: true,
  onlinePaymentsEnabled: true,
  operationalSlaEnabled: true,
  kdsEnabled: true,
  advancedReportsEnabled: true,
  dineInQrEnabled: true,
  combosPromotionsEnabled: true,
  posEnabled: true,
};

const COMPLETE: StorePlanEntitlement = {
  ...PROFESSIONAL,
  maxAssetCount: 150,
  maxAssetStorageBytes: 500 * 1024 * 1024,
  maxBanners: 20,
  customDomainEnabled: true,
  platformBrandingRemovalEnabled: true,
  consumerIdentityEnabled: true,
  consumerConvenienceV2Enabled: true,
  loyaltyEnabled: true,
  loyaltyAdvancedRewardsEnabled: true,
  customerRelationshipEnabled: true,
};

export const STORE_PLANS: Record<
  StorePlanKey,
  { key: StorePlanKey; label: string; description: string; entitlement: StorePlanEntitlement }
> = {
  ESSENTIAL: {
    key: 'ESSENTIAL',
    label: 'Essencial',
    description: 'Cardápio digital, pedidos e personalização visual.',
    entitlement: ESSENTIAL,
  },
  PROFESSIONAL: {
    key: 'PROFESSIONAL',
    label: 'Profissional',
    description:
      'Inclui PDV, cozinha (KDS), mesas com QR, promoções, pagamento online e relatórios.',
    entitlement: PROFESSIONAL,
  },
  COMPLETE: {
    key: 'COMPLETE',
    label: 'Completo',
    description:
      'Tudo do Profissional, mais domínio próprio, marca própria, conta do cliente e fidelidade.',
    entitlement: COMPLETE,
  },
};

function sameSet(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((value) => right.includes(value));
}

/** Plano cujos recursos coincidem exatamente com os da loja, ou `null` se personalizado. */
export function detectStorePlan(
  entitlement: Partial<Record<keyof StorePlanEntitlement, unknown>>,
): StorePlanKey | null {
  for (const plan of Object.values(STORE_PLANS)) {
    const matches = (Object.keys(plan.entitlement) as (keyof StorePlanEntitlement)[]).every(
      (key) => {
        const expected = plan.entitlement[key];
        const actual = entitlement[key] ?? (typeof expected === 'boolean' ? false : undefined);
        if (Array.isArray(expected)) {
          return Array.isArray(actual) && sameSet(expected, actual as string[]);
        }
        return actual === expected;
      },
    );
    if (matches) return plan.key;
  }
  return null;
}

export function storePlanLabel(entitlement: Parameters<typeof detectStorePlan>[0] | null) {
  if (!entitlement) return 'Sem recursos definidos';
  const key = detectStorePlan(entitlement);
  return key ? STORE_PLANS[key].label : 'Personalizado';
}
