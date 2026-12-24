import { MARKETING_WHATSAPP_NUMBER } from '@/content/marketing';
import { formatPlanPrice, type SitePlanPrices } from '@/domain/billing/site-offer';
import { STORE_PLANS, type StorePlanKey } from '@/domain/entitlements/plans';
import {
  STORE_FEATURE_DEFINITIONS,
  type StoreFeatureKey,
} from '@/domain/entitlements/store-features';

// =============================================================================
// Mudança de plano pelo próprio lojista
// =============================================================================
//
// Nesta fase a troca é feita pelo suporte: o botão abre o WhatsApp com a
// mensagem pronta (loja, plano desejado e o recurso que motivou a troca).

export const PLAN_ORDER: readonly StorePlanKey[] = ['ESSENTIAL', 'PROFESSIONAL', 'COMPLETE'];

export interface PlanOffer {
  key: StorePlanKey;
  label: string;
}

export function planOffer(key: StorePlanKey): PlanOffer {
  return { key, label: STORE_PLANS[key].label };
}

/** Primeiro plano, na ordem dos recursos, que inclui o recurso. */
export function minimumPlanForFeature(feature: StoreFeatureKey): PlanOffer | null {
  const field = STORE_FEATURE_DEFINITIONS[feature].entitlementField;
  const key = PLAN_ORDER.find((plan) => STORE_PLANS[plan].entitlement[field] === true);
  return key ? planOffer(key) : null;
}

/**
 * Planos que valem a troca: acima do atual ou, se a loja está num plano
 * personalizado, os que liberam algum dos recursos que faltam.
 */
export function upgradeOptions(
  current: StorePlanKey | null,
  missing: readonly StoreFeatureKey[] = [],
): PlanOffer[] {
  if (current) return PLAN_ORDER.slice(PLAN_ORDER.indexOf(current) + 1).map(planOffer);
  return PLAN_ORDER.filter((plan) =>
    missing.some(
      (feature) =>
        STORE_PLANS[plan].entitlement[STORE_FEATURE_DEFINITIONS[feature].entitlementField] === true,
    ),
  ).map(planOffer);
}

/**
 * "no Profissional · +R$ 10/mês" (com o plano atual conhecido) ou
 * "no Profissional · R$ 40/mês".
 */
export function featurePlanHint(
  feature: StoreFeatureKey,
  currentPriceCents: number | null,
  prices: SitePlanPrices,
): string | null {
  const plan = minimumPlanForFeature(feature);
  if (!plan) return null;
  const price = prices[plan.key];
  if (currentPriceCents !== null && price > currentPriceCents) {
    return `no ${plan.label} · +${formatPlanPrice(price - currentPriceCents)}/mês`;
  }
  return `no ${plan.label} · ${formatPlanPrice(price)}/mês`;
}

export function planUpgradeWhatsappHref(input: {
  storeName: string;
  targetPlan: StorePlanKey;
  featureLabel?: string;
}) {
  const plan = STORE_PLANS[input.targetPlan].label;
  const reason = input.featureLabel ? ` para usar ${input.featureLabel}` : '';
  const text = `Olá! Quero mudar a loja ${input.storeName} para o plano ${plan}${reason}.`;
  return `https://wa.me/${MARKETING_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}
