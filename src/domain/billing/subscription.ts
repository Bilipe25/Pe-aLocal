import type { StorePlanKey } from '@/domain/entitlements/plans';

// =============================================================================
// Mensalidade da loja: teste grátis, período pago e bloqueio suave
// =============================================================================
//
// Regras puras (sem banco nem relógio implícito). O acesso da loja vai até o
// maior entre o fim do teste e o fim do período pago. Depois disso a loja para
// de receber pedidos novos; o painel continua aberto para o lojista regularizar.

export const STORE_TRIAL_DAYS = 30;

/** Avisos começam quando faltam estes dias (ou menos) para o acesso acabar. */
export const SUBSCRIPTION_WARNING_DAYS = 7;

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

export type SubscriptionState =
  | { kind: 'UNMANAGED' }
  | { kind: 'TRIAL'; endsAt: Date; daysLeft: number }
  | { kind: 'ACTIVE'; endsAt: Date; daysLeft: number }
  | { kind: 'EXPIRED'; endedAt: Date | null };

export function trialEndsAtFrom(start: Date, days = STORE_TRIAL_DAYS) {
  return new Date(start.getTime() + days * DAY_MS);
}

/** Instante em que a loja deixa de receber pedidos; `null` = sem cobrança gerida. */
export function subscriptionAccessEndsAt(subscription: SubscriptionDates | null) {
  if (!subscription) return null;
  const { trialEndsAt, paidThrough } = subscription;
  if (!trialEndsAt && !paidThrough) return new Date(0);
  if (!trialEndsAt) return paidThrough;
  if (!paidThrough) return trialEndsAt;
  return paidThrough > trialEndsAt ? paidThrough : trialEndsAt;
}

/** Dias cheios restantes, arredondando para cima (23h restantes = 1 dia). */
function daysUntil(end: Date, now: Date) {
  return Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY_MS));
}

export function resolveSubscriptionState(
  subscription: SubscriptionDates | null,
  now = new Date(),
): SubscriptionState {
  if (!subscription) return { kind: 'UNMANAGED' };
  const { trialEndsAt, paidThrough } = subscription;
  if (paidThrough && paidThrough > now) {
    const endsAt = subscriptionAccessEndsAt(subscription) ?? paidThrough;
    return { kind: 'ACTIVE', endsAt, daysLeft: daysUntil(endsAt, now) };
  }
  if (trialEndsAt && trialEndsAt > now) {
    return { kind: 'TRIAL', endsAt: trialEndsAt, daysLeft: daysUntil(trialEndsAt, now) };
  }
  const endedAt = subscriptionAccessEndsAt(subscription);
  return { kind: 'EXPIRED', endedAt: endedAt && endedAt.getTime() > 0 ? endedAt : null };
}

export function shouldWarnAboutSubscription(state: SubscriptionState) {
  if (state.kind === 'EXPIRED') return true;
  if (state.kind === 'TRIAL') return state.daysLeft <= SUBSCRIPTION_WARNING_DAYS;
  return false;
}

/** Soma meses de calendário mantendo o dia; 31/01 + 1 mês vira o último dia de fevereiro. */
export function addCalendarMonths(date: Date, months: number) {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/**
 * Novo fim do período pago ao registrar um pagamento. Pagar durante o teste
 * não come o mês grátis: o período pago começa quando o acesso atual termina.
 */
export function nextPaidThrough(subscription: SubscriptionDates, now: Date, months = 1) {
  const currentEnd = subscriptionAccessEndsAt(subscription);
  const base = currentEnd && currentEnd > now ? currentEnd : now;
  return addCalendarMonths(base, months);
}
