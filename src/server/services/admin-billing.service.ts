import 'server-only';

import {
  addBillingDays,
  billingDayToDate,
  billingToday,
  dateToBillingDay,
  storePauseStartsOn,
  TRIAL_ENDING_NOTICE_DAYS,
} from '@/domain/billing/invoice-dates';
import {
  BILLING_FILTERS,
  compareStoreBilling,
  matchesBillingFilter,
  resolveStoreBillingStatus,
  type BillingFilter,
} from '@/domain/billing/store-billing-status';
import { sitePlanId } from '@/domain/billing/site-offer';
import { STORE_PLANS } from '@/domain/entitlements/plans';
import { requireSuperAdmin } from '@/server/auth';
import { getDb } from '@/server/database/client';
import {
  getBillingSettings,
  toAutoPause,
  toBillingDay,
} from '@/server/services/store-billing-transaction';

// Leituras da página Cobranças (só Super Admin).

export const BILLING_PAGE_SIZE = 50;
const HISTORY_LIMIT = 30;
const INVOICES_LIMIT = 24;

const subscriptionSelect = {
  billingSituation: true,
  agreedPriceCents: true,
  planId: true,
  trialStartsOn: true,
  trialEndsOn: true,
  nextDueOn: true,
  pausesOn: true,
  billingDay: true,
  trialEndsAt: true,
  paidThrough: true,
  plan: { select: { name: true, monthlyPriceCents: true } },
} as const;

const SITE_PLANS = Object.values(STORE_PLANS).map(({ key, label }) => ({
  id: sitePlanId(key),
  name: label,
}));

/** O que ainda impede de cobrar; vazio = pronto. */
async function listMissingSetup() {
  const db = getDb();
  const settings = await db.platformBillingSettings.findUnique({ where: { id: 'default' } });
  const priced = await db.platformPlan.findMany({
    where: { id: { in: SITE_PLANS.map(({ id }) => id) }, monthlyPriceCents: { not: null } },
    select: { id: true },
  });
  // Plano fora do site só faz falta quando alguma loja cobrada depende dele.
  const others = await db.platformPlan.findMany({
    where: {
      featurePlanKey: null,
      monthlyPriceCents: null,
      subscriptions: { some: { billingSituation: { not: 'EXEMPT' }, agreedPriceCents: null } },
    },
    select: { name: true },
  });
  const unpriced = [
    ...SITE_PLANS.filter(({ id }) => !priced.some((plan) => plan.id === id)),
    ...others,
  ].map(({ name }) => name);
  return [
    unpriced.length ? `o valor de ${unpriced.map((name) => `“${name}”`).join(', ')}` : null,
    settings?.pixKey ? null : 'a chave Pix',
    settings?.pixRecipientName ? null : 'o nome do recebedor',
  ].filter((item) => item !== null);
}

export async function getBillingBoard(
  input: { filter: BillingFilter; query: string; page: number },
  now = new Date(),
) {
  await requireSuperAdmin();
  const db = getDb();
  const today = billingToday(now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const nextMonth = `${addBillingDays(monthStart, 32).slice(0, 7)}-01`;

  const [stores, received, missingSetup] = await Promise.all([
    db.store.findMany({
      select: {
        id: true,
        name: true,
        subscription: { select: subscriptionSelect },
        invoices: {
          where: { status: { in: ['PENDING', 'IN_REVIEW'] } },
          select: { id: true, status: true, dueOn: true, amountCents: true },
        },
      },
    }),
    db.storeInvoice.aggregate({
      where: {
        status: 'PAID',
        paidOn: { gte: billingDayToDate(monthStart), lt: billingDayToDate(nextMonth) },
      },
      _sum: { amountCents: true },
      _count: true,
    }),
    listMissingSetup(),
  ]);

  const totals = {
    received: { cents: received._sum.amountCents ?? 0, count: received._count },
    receivable: { cents: 0, count: 0 },
    overdue: { cents: 0, count: 0 },
    trialsEnding: 0,
  };
  const trialLimit = addBillingDays(today, TRIAL_ENDING_NOTICE_DAYS);

  const rows = stores.map((store) => {
    const invoices = store.invoices.map((invoice) => ({
      ...invoice,
      dueOn: dateToBillingDay(invoice.dueOn),
    }));
    for (const invoice of invoices) {
      const total =
        invoice.status === 'PENDING' && invoice.dueOn < today ? totals.overdue : totals.receivable;
      total.cents += invoice.amountCents;
      total.count += 1;
    }
    const { subscription } = store;
    const trialEndsOn = toBillingDay(subscription?.trialEndsOn ?? null);
    const situation = subscription?.billingSituation ?? 'EXEMPT';
    if (situation === 'TRIAL' && trialEndsOn && trialEndsOn >= today && trialEndsOn <= trialLimit) {
      totals.trialsEnding += 1;
    }
    const status = resolveStoreBillingStatus(
      {
        situation,
        trialEndsOn,
        nextDueOn: toBillingDay(subscription?.nextDueOn ?? null),
        invoices,
      },
      today,
    );
    return {
      id: store.id,
      name: store.name,
      status,
      amountCents:
        invoices.find((invoice) => invoice.id === status.invoiceId)?.amountCents ??
        (situation === 'EXEMPT'
          ? null
          : (subscription?.agreedPriceCents ?? subscription?.plan?.monthlyPriceCents ?? null)),
    };
  });

  const counts = Object.fromEntries(
    Object.keys(BILLING_FILTERS).map((filter) => [
      filter,
      rows.filter((row) => matchesBillingFilter(row.status.kind, filter as BillingFilter)).length,
    ]),
  ) as Record<BillingFilter, number>;
  const query = input.query.trim().toLocaleLowerCase('pt-BR');
  const matching = rows
    .filter(
      (row) =>
        matchesBillingFilter(row.status.kind, input.filter) &&
        row.name.toLocaleLowerCase('pt-BR').includes(query),
    )
    .sort(compareStoreBilling);
  const pageCount = Math.max(1, Math.ceil(matching.length / BILLING_PAGE_SIZE));
  const page = Math.min(Math.max(1, input.page), pageCount);

  return {
    today,
    totals,
    counts,
    missingSetup,
    page,
    pageCount,
    rows: matching.slice((page - 1) * BILLING_PAGE_SIZE, page * BILLING_PAGE_SIZE),
  };
}

export type BillingBoard = Awaited<ReturnType<typeof getBillingBoard>>;

export async function getStoreBillingDetail(storeId: string, now = new Date()) {
  await requireSuperAdmin();
  const db = getDb();
  const today = billingToday(now);
  const store = await db.store.findUnique({
    where: { id: storeId },
    select: {
      id: true,
      tenantId: true,
      name: true,
      phone: true,
      whatsapp: true,
      createdAt: true,
      subscription: { select: subscriptionSelect },
      invoices: {
        orderBy: [{ dueOn: 'desc' }, { createdAt: 'desc' }],
        take: INVOICES_LIMIT,
        select: {
          id: true,
          kind: true,
          status: true,
          periodKey: true,
          description: true,
          amountCents: true,
          dueOn: true,
          extendedUntil: true,
          reportedAt: true,
          paidOn: true,
          paymentMethod: true,
          externalPaymentId: true,
          confirmedBy: { select: { name: true } },
        },
      },
      billingEvents: {
        orderBy: { createdAt: 'desc' },
        take: HISTORY_LIMIT,
        select: {
          id: true,
          type: true,
          createdAt: true,
          metadata: true,
          actor: { select: { name: true } },
          invoice: { select: { periodKey: true, description: true } },
        },
      },
    },
  });
  if (!store) return null;
  const plans = await db.platformPlan.findMany({
    where: { isActive: true },
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    select: { id: true, name: true, monthlyPriceCents: true },
  });

  const { subscription } = store;
  const invoices = store.invoices.map((invoice) => ({
    ...invoice,
    dueOn: dateToBillingDay(invoice.dueOn),
    extendedUntil: toBillingDay(invoice.extendedUntil),
    paidOn: toBillingDay(invoice.paidOn),
  }));
  const situation = subscription?.billingSituation ?? 'EXEMPT';
  const trialEndsOn = toBillingDay(subscription?.trialEndsOn ?? null);
  const nextDueOn = toBillingDay(subscription?.nextDueOn ?? null);
  const pausesOn = toBillingDay(subscription?.pausesOn ?? null);
  const pauseStartsOn = pausesOn
    ? storePauseStartsOn(pausesOn, toAutoPause(await getBillingSettings(db)))
    : null;
  const legacyEnd = [subscription?.trialEndsAt, subscription?.paidThrough]
    .filter((date) => date != null)
    .map((date) => billingToday(date))
    .sort()
    .at(-1);

  return {
    today,
    scope: { tenantId: store.tenantId, storeId: store.id },
    name: store.name,
    phone: store.whatsapp || store.phone,
    createdAt: store.createdAt,
    situation,
    trialEndsOn,
    nextDueOn,
    /** Dia em que a loja para (ou parou) de receber pedidos, com a chave ligada. */
    pauseStartsOn,
    /** Teste ou período pago no modelo anterior: a loja isenta não perde esses dias. */
    guaranteedUntil: legacyEnd && legacyEnd >= today ? legacyEnd : null,
    planId: subscription?.planId ?? null,
    planName: subscription?.plan?.name ?? null,
    agreedPriceCents: subscription?.agreedPriceCents ?? null,
    priceCents: subscription?.agreedPriceCents ?? subscription?.plan?.monthlyPriceCents ?? null,
    status: resolveStoreBillingStatus({ situation, trialEndsOn, nextDueOn, invoices }, today),
    invoices,
    events: store.billingEvents,
    plans,
  };
}

export type StoreBillingDetail = NonNullable<Awaited<ReturnType<typeof getStoreBillingDetail>>>;

/** Contador do menu: faturas em que o dono avisou que pagou. */
export async function countInvoicesToReview() {
  await requireSuperAdmin();
  return getDb().storeInvoice.count({ where: { status: 'IN_REVIEW' } });
}
