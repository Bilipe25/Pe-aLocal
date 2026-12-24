import type { StorePlanKey } from '@/domain/entitlements/plans';

// =============================================================================
// Mensalidade da loja: teste grátis e período pago
// =============================================================================
//
// Regras puras (sem banco nem relógio implícito). O período da loja vai até o
// maior entre o fim do teste e o fim do período pago. O fim do período é só
// informativo: a loja continua recebendo pedidos.

/** Valores iniciais; quem manda é a tela de Configurações do Super Admin. */
export const STORE_TRIAL_DAYS = 30;

export const STORE_PLAN_MONTHLY_PRICE_CENTS: Record<StorePlanKey, number> = {
  ESSENTIAL: 3000,
  PROFESSIONAL: 4000,
  COMPLETE: 5000,
};

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SubscriptionDates {
  trialEndsAt: Date | null;
  paidThrough: Date | null;
}

export function trialEndsAtFrom(start: Date, days = STORE_TRIAL_DAYS) {
  return new Date(start.getTime() + days * DAY_MS);
}

/** Fim do teste ou do período pago, o que for maior; `null` = sem cobrança gerida. */
export function subscriptionAccessEndsAt(subscription: SubscriptionDates | null) {
  if (!subscription) return null;
  const { trialEndsAt, paidThrough } = subscription;
  if (!trialEndsAt && !paidThrough) return new Date(0);
  if (!trialEndsAt) return paidThrough;
  if (!paidThrough) return trialEndsAt;
  return paidThrough > trialEndsAt ? paidThrough : trialEndsAt;
}
