import 'server-only';

import {
  addBillingDays,
  billingDayToDate,
  billingToday,
  MIN_DAYS_BEFORE_PAUSE,
} from '@/domain/billing/invoice-dates';
import { DEFAULT_SITE_OFFER, sitePlanId } from '@/domain/billing/site-offer';
import { STORE_PLANS, type StorePlanKey } from '@/domain/entitlements/plans';
import { normalizePixKey } from '@/lib/brazil';
import {
  billingSettingsSchema,
  platformPlanSchema,
  sitePlanPriceSchema,
} from '@/schemas/store-billing';
import { requireSuperAdmin } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, NotFoundError, ValidationError } from '@/server/errors';
import {
  changeStoreBilling,
  ensureSitePlan,
  getBillingSettings,
  parseBillingInput,
} from '@/server/services/store-billing-transaction';

// Configuração da cobrança das lojas (só Super Admin). A auditoria guarda quais
// campos mudaram, sem a chave Pix.

export async function getPlatformBillingSettings(now = new Date()) {
  await requireSuperAdmin();
  const db = getDb();
  const settings = await db.platformBillingSettings.findUniqueOrThrow({
    where: { id: 'default' },
    include: { updatedBy: { select: { name: true } } },
  });
  const plans = await db.platformPlan.findMany({
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    include: { _count: { select: { subscriptions: true } } },
  });
  // O plano do site aparece mesmo antes de existir no banco: ele nasce ao ser usado.
  const sitePlans = Object.values(STORE_PLANS).map(({ key, label }) => {
    const plan = plans.find(({ id }) => id === sitePlanId(key));
    return {
      key,
      label,
      monthlyPriceCents: plan?.monthlyPriceCents ?? null,
      /** O que o site mostra enquanto o valor não é salvo. */
      advertisedPriceCents: plan?.monthlyPriceCents ?? DEFAULT_SITE_OFFER.prices[key],
      stores: plan?._count.subscriptions ?? 0,
    };
  });
  return {
    settings,
    sitePlans,
    plans: plans.filter(({ featurePlanKey }) => !featurePlanKey),
    pausing: await listStoresPausingSoon(now),
  };
}

/** Lojas que param no primeiro dia possível se a chave for ligada (ou já ligada) agora. */
async function listStoresPausingSoon(now: Date) {
  const first = addBillingDays(billingToday(now), MIN_DAYS_BEFORE_PAUSE + 1);
  const stores = await getDb().storeSubscription.findMany({
    where: { pausesOn: { not: null, lte: billingDayToDate(first) } },
    orderBy: { pausesOn: 'asc' },
    select: { store: { select: { name: true } } },
  });
  return { on: first, names: stores.map(({ store }) => store.name) };
}

/**
 * Liga ou desliga a pausa automática. Ao ligar, ninguém para antes de 2 dias
 * inteiros. Devolve as lojas que podem ter mudado na hora, para limpar o cache.
 */
export async function setAutoPause(enabled: boolean, now = new Date()) {
  const session = await requireSuperAdmin();
  const db = getDb();
  const today = billingDayToDate(billingToday(now));
  await db.$transaction(async (tx) => {
    const current = await getBillingSettings(tx);
    // Ligar de novo não pode recomeçar a contagem.
    if (current.autoPauseEnabled === enabled) return;
    if (enabled && (!current.pixKey || !current.pixRecipientName)) {
      throw new BusinessRuleError(
        'Cadastre a chave Pix e o recebedor antes: sem isso a loja pausada não consegue pagar.',
      );
    }
    await tx.platformBillingSettings.update({
      where: { id: 'default' },
      data: {
        autoPauseEnabled: enabled,
        autoPauseEnabledOn: enabled ? today : null,
        updatedById: session.userId,
      },
    });
    await tx.auditLog.create({
      data: {
        userId: session.userId,
        action: 'UPDATE',
        entity: 'PlatformBillingSettings',
        entityId: 'default',
        metadata: { operation: enabled ? 'auto_pause_enabled' : 'auto_pause_disabled' },
      },
    });
  });
  return db.store.findMany({
    where: { subscription: { pausesOn: { lte: today } } },
    select: { id: true, slug: true },
  });
}

export async function updatePlatformBillingSettings(input: unknown, now = new Date()) {
  const session = await requireSuperAdmin();
  const parsed = parseBillingInput(billingSettingsSchema, input);
  const data = {
    ...parsed,
    pixKey: parsed.pixKeyType ? normalizePixKey(parsed.pixKeyType, parsed.pixKey) : null,
    pixRecipientName: parsed.pixRecipientName || null,
  };
  const db = getDb();
  const pauseDaysChanged = await db.$transaction(async (tx) => {
    const current = await getBillingSettings(tx);
    const changed = (Object.keys(data) as (keyof typeof data)[]).filter(
      (key) => current[key] !== data[key],
    );
    if (changed.length === 0) return false;
    if (current.autoPauseEnabled && (!data.pixKey || !data.pixRecipientName)) {
      throw new ValidationError(
        'Desligue a pausa automática antes de tirar a chave Pix ou o recebedor.',
      );
    }
    // Prazo menor não para ninguém de surpresa: a contagem mínima recomeça.
    const shorter =
      current.autoPauseEnabled && data.overdueDaysToPause < current.overdueDaysToPause;
    await tx.platformBillingSettings.update({
      where: { id: 'default' },
      data: {
        ...data,
        ...(shorter ? { autoPauseEnabledOn: billingDayToDate(billingToday(now)) } : {}),
        updatedById: session.userId,
      },
    });
    await tx.auditLog.create({
      data: {
        userId: session.userId,
        action: 'UPDATE',
        entity: 'PlatformBillingSettings',
        entityId: 'default',
        metadata: { changed },
      },
    });
    return changed.includes('overdueDaysToPause');
  });

  if (pauseDaysChanged) {
    // A data da pausa fica guardada na assinatura: refaz a de quem deve.
    const stores = await db.storeSubscription.findMany({
      where: { pausesOn: { not: null } },
      select: { tenantId: true, storeId: true },
    });
    for (const store of stores) await changeStoreBilling(store, async () => undefined);
  }
}

/** Preço de um plano do site: vale no site, no cadastro e nas próximas faturas. */
export async function setSitePlanPrice(key: StorePlanKey, input: unknown) {
  const session = await requireSuperAdmin();
  if (!Object.hasOwn(STORE_PLANS, key)) throw new NotFoundError('Plano');
  const { monthlyPriceCents } = parseBillingInput(sitePlanPriceSchema, input);
  await getDb().$transaction(async (tx) => {
    const id = await ensureSitePlan(tx, key);
    const current = await tx.platformPlan.findUniqueOrThrow({ where: { id } });
    if (current.monthlyPriceCents === monthlyPriceCents) return;
    await tx.platformPlan.update({ where: { id }, data: { monthlyPriceCents } });
    await tx.auditLog.create({
      data: {
        userId: session.userId,
        action: 'UPDATE',
        entity: 'PlatformPlan',
        entityId: id,
        metadata: {
          name: current.name,
          previousPriceCents: current.monthlyPriceCents,
          monthlyPriceCents,
        },
      },
    });
  });
}

/** Cria (`planId` nulo) ou altera um plano. Faturas já criadas guardam o valor delas. */
export async function savePlatformPlan(planId: string | null, input: unknown) {
  const session = await requireSuperAdmin();
  const data = parseBillingInput(platformPlanSchema, input);
  await getDb().$transaction(async (tx) => {
    const current = planId ? await tx.platformPlan.findUnique({ where: { id: planId } }) : null;
    // Plano do site muda só por `setSitePlanPrice`: nome e recursos são fixos.
    if (planId && (!current || current.featurePlanKey)) throw new NotFoundError('Plano');
    if (current?.isDefault && !data.isActive) {
      throw new ValidationError('O plano padrão precisa ficar disponível.');
    }
    const plan = planId
      ? await tx.platformPlan.update({ where: { id: planId }, data })
      : await tx.platformPlan.create({ data });
    await tx.auditLog.create({
      data: {
        userId: session.userId,
        action: planId ? 'UPDATE' : 'CREATE',
        entity: 'PlatformPlan',
        entityId: plan.id,
        metadata: {
          name: data.name,
          isActive: data.isActive,
          previousPriceCents: current?.monthlyPriceCents ?? null,
          monthlyPriceCents: data.monthlyPriceCents,
        },
      },
    });
  });
}
