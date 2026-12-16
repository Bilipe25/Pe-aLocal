import 'server-only';

import { z } from 'zod';

import {
  STORE_PLAN_MONTHLY_PRICE_CENTS,
  nextPaidThrough,
  resolveSubscriptionState,
  type SubscriptionState,
} from '@/domain/billing/subscription';
import { STORE_PLANS, type StorePlanKey } from '@/domain/entitlements/plans';
import { validationDetails } from '@/schemas/admin-provisioning';
import { requireSuperAdmin } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { NotFoundError, ValidationError } from '@/server/errors';

// =============================================================================
// Mensalidade da loja (cobrança manual por enquanto)
// =============================================================================
//
// O lojista paga por Pix combinado no WhatsApp e o super admin registra o
// pagamento aqui. Cada registro estende o período pago a partir do fim do
// acesso atual, então pagar antes do vencimento não perde dias.

export interface StoreSubscriptionOverview {
  state: SubscriptionState;
  planKey: StorePlanKey;
  planLabel: string;
  monthlyPriceCents: number;
  lastPaymentAt: Date | null;
}

function isPlanKey(value: string): value is StorePlanKey {
  return value in STORE_PLANS;
}

export async function getStoreSubscriptionOverview(
  tenantId: string,
  storeId: string,
  now = new Date(),
): Promise<StoreSubscriptionOverview | null> {
  const subscription = await getDb().storeSubscription.findFirst({
    where: { tenantId, storeId },
    select: {
      planKey: true,
      monthlyPriceCents: true,
      trialEndsAt: true,
      paidThrough: true,
      lastPaymentAt: true,
    },
  });
  if (!subscription) return null;
  const planKey = isPlanKey(subscription.planKey) ? subscription.planKey : 'ESSENTIAL';
  return {
    state: resolveSubscriptionState(subscription, now),
    planKey,
    planLabel: STORE_PLANS[planKey].label,
    monthlyPriceCents: subscription.monthlyPriceCents,
    lastPaymentAt: subscription.lastPaymentAt,
  };
}

const recordPaymentSchema = z.object({
  months: z.coerce.number().int().min(1, 'Mínimo de 1 mês.').max(12, 'Máximo de 12 meses.'),
  planKey: z.enum(['ESSENTIAL', 'PROFESSIONAL', 'COMPLETE']).optional(),
});

/** Super admin registra uma mensalidade paga (Pix, transferência etc.). */
export async function recordStoreSubscriptionPayment(
  tenantId: string,
  storeId: string,
  input: unknown,
  now = new Date(),
) {
  const session = await requireSuperAdmin();
  const parsed = recordPaymentSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Revise os campos destacados.', validationDetails(parsed.error));
  }
  const { months } = parsed.data;

  return getDb().$transaction(async (tx) => {
    const store = await tx.store.findFirst({
      where: { id: storeId, tenantId },
      select: {
        id: true,
        subscription: {
          select: { planKey: true, trialEndsAt: true, paidThrough: true },
        },
      },
    });
    if (!store) throw new NotFoundError('Loja', storeId);

    const current = store.subscription;
    const planKey =
      parsed.data.planKey ??
      (current && isPlanKey(current.planKey) ? current.planKey : 'ESSENTIAL');
    const paidThrough = nextPaidThrough(
      { trialEndsAt: current?.trialEndsAt ?? null, paidThrough: current?.paidThrough ?? null },
      now,
      months,
    );
    const monthlyPriceCents = STORE_PLAN_MONTHLY_PRICE_CENTS[planKey];

    await tx.storeSubscription.upsert({
      where: { storeId },
      create: {
        tenantId,
        storeId,
        planKey,
        monthlyPriceCents,
        paidThrough,
        lastPaymentAt: now,
      },
      update: { planKey, monthlyPriceCents, paidThrough, lastPaymentAt: now },
    });
    await tx.auditLog.create({
      data: {
        tenantId,
        storeId,
        userId: session.userId,
        action: 'PAYMENT_CONFIRMED',
        entity: 'StoreSubscription',
        entityId: storeId,
        metadata: {
          months,
          planKey,
          amountCents: monthlyPriceCents * months,
          paidThrough: paidThrough.toISOString(),
          origin: 'PLATFORM_ADMIN',
        },
      },
    });
    return { paidThrough };
  });
}
