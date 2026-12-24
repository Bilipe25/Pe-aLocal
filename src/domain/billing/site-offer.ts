import { STORE_PLAN_MONTHLY_PRICE_CENTS, STORE_TRIAL_DAYS } from '@/domain/billing/subscription';
import type { StorePlanKey } from '@/domain/entitlements/plans';

// =============================================================================
// O que o site promete: preço de cada plano e dias de teste
// =============================================================================
//
// Quem define é o Super Admin, em Configurações. O mesmo plano que dá o preço
// ao site dá o valor da fatura, então os dois nunca divergem.

export type SitePlanPrices = Record<StorePlanKey, number>;

export interface SiteOffer {
  trialDays: number;
  /** Preço mensal em centavos. */
  prices: SitePlanPrices;
}

/** O que o site já anunciava; vale para o plano que ainda não tem valor salvo. */
export const DEFAULT_SITE_OFFER: SiteOffer = {
  trialDays: STORE_TRIAL_DAYS,
  prices: STORE_PLAN_MONTHLY_PRICE_CENTS,
};

/** ID fixo: o banco garante um só plano do site para cada pacote de recursos. */
export function sitePlanId(key: StorePlanKey) {
  return `site-${key.toLowerCase()}`;
}

/** "R$ 40" ou "R$ 39,90": preço de plano sem centavos quando redondo. */
export function formatPlanPrice(cents: number) {
  const value = cents / 100;
  return `R$ ${value.toLocaleString('pt-BR', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/** "30 dias" ou "1 dia". */
export function formatTrialDays(days: number) {
  return `${days} ${days === 1 ? 'dia' : 'dias'}`;
}
