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
  orderPrintingEnabled: true,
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
      'Inclui PDV, cozinha (KDS), impressão automática, mesas com QR, promoções, pagamento online e relatórios.',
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

/**
 * Recursos que dependem de outro: sem o recurso base, os dependentes não podem
 * ficar ligados (mesma regra do schema de entitlements).
 */
export const ENTITLEMENT_DEPENDENTS: Partial<
  Record<keyof StorePlanEntitlement, readonly (keyof StorePlanEntitlement)[]>
> = {
  consumerIdentityEnabled: [
    'consumerConvenienceV2Enabled',
    'loyaltyEnabled',
    'loyaltyAdvancedRewardsEnabled',
    'customerRelationshipEnabled',
  ],
  loyaltyEnabled: ['loyaltyAdvancedRewardsEnabled'],
};

/** Campo indisponível neste ambiente e todos os que dependem dele. */
export function expandUnavailableFields(
  unavailable: readonly (keyof StorePlanEntitlement)[],
): Set<keyof StorePlanEntitlement> {
  const result = new Set<keyof StorePlanEntitlement>();
  const visit = (field: keyof StorePlanEntitlement) => {
    if (result.has(field)) return;
    result.add(field);
    for (const dependent of ENTITLEMENT_DEPENDENTS[field] ?? []) visit(dependent);
  };
  unavailable.forEach(visit);
  return result;
}

/**
 * Entitlement do plano sem o que não funciona neste ambiente (ex.: Pix
 * automático sem Mercado Pago ligado). `skipped` lista o que ficou de fora.
 */
export function resolveStorePlanEntitlement(
  key: StorePlanKey,
  unavailable: readonly (keyof StorePlanEntitlement)[] = [],
): { entitlement: StorePlanEntitlement; skipped: (keyof StorePlanEntitlement)[] } {
  const blocked = expandUnavailableFields(unavailable);
  const entitlement = { ...STORE_PLANS[key].entitlement };
  const skipped: (keyof StorePlanEntitlement)[] = [];
  for (const field of blocked) {
    if (entitlement[field] === true) {
      (entitlement as Record<string, unknown>)[field] = false;
      skipped.push(field);
    }
  }
  return { entitlement, skipped };
}

/**
 * Plano cujos recursos coincidem com os da loja, ou `null` se personalizado.
 * Campos indisponíveis no ambiente não contam: um plano aplicado sem eles
 * continua sendo reconhecido.
 */
export function detectStorePlan(
  entitlement: Partial<Record<keyof StorePlanEntitlement, unknown>>,
  unavailable: readonly (keyof StorePlanEntitlement)[] = [],
): StorePlanKey | null {
  const ignored = expandUnavailableFields(unavailable);
  for (const plan of Object.values(STORE_PLANS)) {
    const matches = (Object.keys(plan.entitlement) as (keyof StorePlanEntitlement)[]).every(
      (key) => {
        const expected = plan.entitlement[key];
        if (ignored.has(key) && entitlement[key] !== true) return true;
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

export function storePlanLabel(
  entitlement: Parameters<typeof detectStorePlan>[0] | null,
  unavailable: Parameters<typeof detectStorePlan>[1] = [],
) {
  if (!entitlement) return 'Sem recursos definidos';
  const key = detectStorePlan(entitlement, unavailable);
  return key ? STORE_PLANS[key].label : 'Personalizado';
}
