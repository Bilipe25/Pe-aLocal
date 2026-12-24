import 'server-only';

import {
  billingDayToDate,
  billingToday,
  firstDueAfterTrial,
  type BillingDay,
} from '@/domain/billing/invoice-dates';
import { subscriptionAccessEndsAt } from '@/domain/billing/subscription';
import { billingSituationSchema, storePlanPriceSchema } from '@/schemas/store-billing';
import { unavailableEntitlementFields } from '@/domain/entitlements/availability';
import { detectStorePlan } from '@/domain/entitlements/plans';
import { requireSuperAdmin } from '@/server/auth';
import { BusinessRuleError, ValidationError } from '@/server/errors';
import { getEntitlementEnvironmentAvailability } from '@/server/services/entitlement-availability';
import {
  changeStoreBilling,
  ensureSitePlan,
  getBillingSettings,
  parseBillingInput,
  recordBillingEvent,
  toBillingDay,
  type BillingTx,
  type StoreScope,
} from '@/server/services/store-billing-transaction';

// =============================================================================
// Situação da loja na cobrança: isenta, em teste ou cobrada (só Super Admin)
// =============================================================================

/** Plano do site com os recursos da loja; recursos personalizados usam o plano padrão. */
async function pickPlanId(tx: BillingTx, { storeId }: StoreScope) {
  const entitlement = await tx.storeEntitlement.findUnique({ where: { storeId } });
  const key = entitlement
    ? detectStorePlan(
        entitlement,
        unavailableEntitlementFields(getEntitlementEnvironmentAvailability()),
      )
    : null;
  if (key) return ensureSitePlan(tx, key);
  const plan = await tx.platformPlan.findFirst({
    where: { isDefault: true, isActive: true },
    select: { id: true },
  });
  if (!plan) throw new BusinessRuleError('Defina um plano padrão antes de cobrar lojas.');
  return plan.id;
}

/**
 * Define a situação da loja. Serve também para prolongar o teste (`TRIAL` com
 * um fim mais distante). Nunca encurta um teste ou período já pago.
 */
export async function setStoreBillingSituation(
  scope: StoreScope,
  input: unknown,
  now = new Date(),
) {
  const session = await requireSuperAdmin();
  const next = parseBillingInput(billingSituationSchema, input);
  const today = billingToday(now);

  return changeStoreBilling(scope, async (tx) => {
    const current = await tx.storeSubscription.findUniqueOrThrow({
      where: { storeId: scope.storeId },
    });

    let data: {
      trialStartsOn?: Date;
      trialEndsOn?: Date;
      nextDueOn: Date | null;
      billingDay: number | null;
      planId?: string;
    } = { nextDueOn: null, billingDay: null };

    if (next.situation !== 'EXEMPT') {
      // Fim do que a loja já tem garantido, no modelo novo ou no anterior.
      const previousEnd =
        current.trialEndsAt || current.paidThrough ? subscriptionAccessEndsAt(current) : null;
      const guaranteed = [
        today,
        previousEnd ? billingToday(previousEnd) : today,
        toBillingDay(current.trialEndsOn) ?? today,
      ].reduce((max, day) => (day > max ? day : max));
      const chosen: BillingDay = next.situation === 'TRIAL' ? next.trialEndsOn : next.nextDueOn;
      if (chosen < guaranteed) {
        throw new ValidationError(
          `Escolha uma data a partir de ${guaranteed.split('-').reverse().join('/')}: a loja já tem esse período garantido.`,
        );
      }

      if (next.situation === 'TRIAL') {
        if (current.billingSituation === 'ACTIVE') {
          throw new BusinessRuleError('Esta loja já saiu do teste. Dê prazo na fatura ou isente.');
        }
        const first = firstDueAfterTrial(next.trialEndsOn, await getBillingSettings(tx));
        const startsOn =
          toBillingDay(current.trialStartsOn) ??
          (current.trialEndsAt ? billingToday(current.createdAt) : today);
        data = {
          trialStartsOn: billingDayToDate(startsOn),
          trialEndsOn: billingDayToDate(next.trialEndsOn),
          nextDueOn: billingDayToDate(first.nextDueOn),
          billingDay: first.billingDay,
        };
      } else {
        const dueDay = Number(next.nextDueOn.slice(8));
        const lastDay = new Date(
          Date.UTC(Number(next.nextDueOn.slice(0, 4)), Number(next.nextDueOn.slice(5, 7)), 0),
        ).getUTCDate();
        const billingDay = next.billingDay ?? dueDay;
        if (Math.min(billingDay, lastDay) !== dueDay) {
          throw new ValidationError('O dia fixo não combina com o primeiro vencimento.');
        }
        data = { nextDueOn: billingDayToDate(next.nextDueOn), billingDay };
      }

      if (!current.planId) {
        data.planId = await pickPlanId(tx, scope);
      }
    }

    await tx.storeSubscription.update({
      where: { storeId: scope.storeId },
      // A data da pausa sai antes: o banco não aceita loja isenta com pausa marcada.
      data: { ...data, billingSituation: next.situation, pausesOn: null },
    });
    await recordBillingEvent(tx, scope, {
      type: 'SITUATION_CHANGED',
      actorId: session.userId,
      metadata: {
        from: current.billingSituation,
        to: next.situation,
        previousTrialEndsOn: toBillingDay(current.trialEndsOn),
        trialEndsOn: toBillingDay(data.trialEndsOn ?? null),
        nextDueOn: toBillingDay(data.nextDueOn),
      },
    });
    return {
      situation: next.situation,
      /** Faturas em aberto não somem ao isentar: o Super Admin decide se cancela. */
      openInvoices: await tx.storeInvoice.count({
        where: { storeId: scope.storeId, status: { in: ['PENDING', 'IN_REVIEW'] } },
      }),
    };
  });
}

/** Plano e valor combinado valem para as próximas faturas; as já criadas não mudam. */
export async function setStorePlanPrice(scope: StoreScope, input: unknown) {
  const session = await requireSuperAdmin();
  const { planId, agreedPriceCents } = parseBillingInput(storePlanPriceSchema, input);
  return changeStoreBilling(scope, async (tx) => {
    const plan = await tx.platformPlan.findFirst({
      where: { id: planId, isActive: true },
      select: { id: true },
    });
    if (!plan) throw new ValidationError('Este plano não está disponível.');
    const current = await tx.storeSubscription.findUniqueOrThrow({
      where: { storeId: scope.storeId },
      select: { planId: true, agreedPriceCents: true },
    });
    if (current.planId === planId && current.agreedPriceCents === agreedPriceCents) return;
    await tx.storeSubscription.update({
      where: { storeId: scope.storeId },
      data: { planId, agreedPriceCents },
    });
    await recordBillingEvent(tx, scope, {
      type: 'PRICE_CHANGED',
      actorId: session.userId,
      metadata: { from: current, to: { planId, agreedPriceCents } },
    });
  });
}
