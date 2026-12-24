import 'server-only';

import type { Prisma } from '@prisma/client';
import type { z } from 'zod';

import {
  billingDayToDate,
  billingToday,
  dateToBillingDay,
  startTrial,
  storePausesOn,
  type AutoPause,
  type BillingDay,
} from '@/domain/billing/invoice-dates';
import type { BillingNoticeKind } from '@/domain/billing/billing-notices';
import { sitePlanId } from '@/domain/billing/site-offer';
import { STORE_PLAN_MONTHLY_PRICE_CENTS, trialEndsAtFrom } from '@/domain/billing/subscription';
import { STORE_PLANS, type StorePlanKey } from '@/domain/entitlements/plans';
import { validationDetails } from '@/schemas/admin-provisioning';
import { getDb } from '@/server/database/client';
import { NotFoundError, ValidationError } from '@/server/errors';

// Base comum das mudanças de cobrança. Toda mudança passa por
// `changeStoreBilling`: uma por vez em cada loja, com a data da pausa
// recalculada na mesma transação.

export type BillingTx = Prisma.TransactionClient;

export type StoreBillingEventType =
  | 'PAYMENT_REPORTED'
  | 'PAYMENT_CONFIRMED'
  | 'PAYMENT_NOT_FOUND'
  | 'PAYMENT_UNDONE'
  | 'INVOICE_CREATED'
  | 'INVOICE_EXTENDED'
  | 'INVOICE_CANCELLED'
  | 'SITUATION_CHANGED'
  | 'PRICE_CHANGED'
  | BillingNoticeEventType;

/** Avisos enviados ao dono pela tarefa automática. */
export type BillingNoticeEventType = `NOTICE_${Exclude<BillingNoticeKind, 'PAUSED'>}`;

export interface StoreScope {
  tenantId: string;
  storeId: string;
}

export function parseBillingInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Revise os campos destacados.', validationDetails(parsed.error));
  }
  return parsed.data;
}

export function toBillingDay(date: Date | null): BillingDay | null {
  return date ? dateToBillingDay(date) : null;
}

export function toAutoPause(settings: {
  autoPauseEnabled: boolean;
  autoPauseEnabledOn: Date | null;
}): AutoPause {
  return {
    enabled: settings.autoPauseEnabled,
    enabledOn: toBillingDay(settings.autoPauseEnabledOn),
  };
}

export function getBillingSettings(tx: Pick<BillingTx, 'platformBillingSettings'>) {
  // A migration cria a linha; sem ela, a cobrança para com erro em vez de adivinhar prazos.
  return tx.platformBillingSettings.findUniqueOrThrow({ where: { id: 'default' } });
}

export async function recordBillingEvent(
  tx: BillingTx,
  scope: StoreScope,
  event: {
    type: StoreBillingEventType;
    actorId: string | null;
    invoiceId?: string;
    metadata?: Prisma.InputJsonObject;
  },
) {
  await tx.storeBillingEvent.create({
    data: { tenantId: scope.tenantId, storeId: scope.storeId, ...event },
  });
}

/** Plano do site para estes recursos. Nasce sem valor até o Super Admin definir. */
export async function ensureSitePlan(tx: BillingTx, key: StorePlanKey) {
  const id = sitePlanId(key);
  await tx.platformPlan.createMany({
    data: { id, name: STORE_PLANS[key].label, featurePlanKey: key },
    skipDuplicates: true,
  });
  return id;
}

/** Situação de uma loja nova. A cobrada só existe depois do teste. */
export type InitialBillingSituation = 'TRIAL' | 'EXEMPT';

/**
 * Começo da cobrança de uma loja nova, na mesma transação que cria a loja. A
 * mensalidade é a do plano escolhido, a mesma que o site mostra.
 */
export async function startStoreBilling(
  tx: BillingTx,
  scope: StoreScope,
  data: { situation: InitialBillingSituation; plan: StorePlanKey; actorId: string; now: Date },
) {
  // Colunas obrigatórias do modelo anterior; não decidem a cobrança.
  const legacy = {
    ...scope,
    planKey: data.plan,
    monthlyPriceCents: STORE_PLAN_MONTHLY_PRICE_CENTS[data.plan],
  };
  if (data.situation === 'EXEMPT') {
    await tx.storeSubscription.create({ data: { ...legacy, billingSituation: 'EXEMPT' } });
    await recordBillingEvent(tx, scope, {
      type: 'SITUATION_CHANGED',
      actorId: data.actorId,
      metadata: { from: null, to: 'EXEMPT' },
    });
    return;
  }
  const settings = await getBillingSettings(tx);
  const trial = startTrial(billingToday(data.now), settings);
  const planId = await ensureSitePlan(tx, data.plan);
  await tx.storeSubscription.create({
    data: {
      ...legacy,
      billingSituation: 'TRIAL',
      planId,
      trialStartsOn: billingDayToDate(trial.trialStartsOn),
      trialEndsOn: billingDayToDate(trial.trialEndsOn),
      nextDueOn: billingDayToDate(trial.nextDueOn),
      billingDay: trial.billingDay,
      // Ainda alimenta os números de adesão da visão geral.
      trialEndsAt: trialEndsAtFrom(data.now, settings.trialDays),
    },
  });
  await recordBillingEvent(tx, scope, {
    type: 'SITUATION_CHANGED',
    actorId: data.actorId,
    metadata: {
      from: null,
      to: 'TRIAL',
      trialEndsOn: trial.trialEndsOn,
      nextDueOn: trial.nextDueOn,
    },
  });
}

async function refreshPauseDate(tx: BillingTx, { storeId }: StoreScope) {
  // Em sequência: a transação usa uma conexão só.
  const settings = await getBillingSettings(tx);
  const subscription = await tx.storeSubscription.findUniqueOrThrow({
    where: { storeId },
    select: { billingSituation: true },
  });
  const invoices = await tx.storeInvoice.findMany({
    where: { storeId, status: { in: ['PENDING', 'IN_REVIEW'] } },
    select: { status: true, dueOn: true, extendedUntil: true },
  });
  const pausesOn =
    subscription.billingSituation === 'EXEMPT'
      ? null
      : storePausesOn(
          invoices.map((invoice) => ({
            status: invoice.status,
            dueOn: dateToBillingDay(invoice.dueOn),
            extendedUntil: toBillingDay(invoice.extendedUntil),
          })),
          settings,
        );
  await tx.storeSubscription.update({
    where: { storeId },
    data: { pausesOn: pausesOn ? billingDayToDate(pausesOn) : null },
  });
}

/**
 * Executa uma mudança com a cobrança da loja travada. Loja criada antes da
 * cobrança ganha aqui a assinatura, isenta.
 */
export async function changeStoreBilling<T>(
  { tenantId, storeId }: StoreScope,
  change: (tx: BillingTx) => Promise<T>,
): Promise<T> {
  return getDb().$transaction(async (tx) => {
    const store = await tx.store.findFirst({
      where: { id: storeId, tenantId },
      select: { id: true },
    });
    if (!store) throw new NotFoundError('Loja');
    await tx.storeSubscription.createMany({
      data: {
        tenantId,
        storeId,
        // Colunas obrigatórias do modelo anterior; não decidem a cobrança.
        planKey: 'ESSENTIAL',
        monthlyPriceCents: STORE_PLAN_MONTHLY_PRICE_CENTS.ESSENTIAL,
      },
      skipDuplicates: true,
    });
    await tx.$executeRaw`SELECT "id" FROM "store_subscriptions" WHERE "storeId" = ${storeId} FOR UPDATE`;
    const result = await change(tx);
    await refreshPauseDate(tx, { tenantId, storeId });
    return result;
  });
}
