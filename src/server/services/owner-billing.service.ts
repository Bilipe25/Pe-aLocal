import 'server-only';

import { billingNoticeCopy, resolveOwnerNotice } from '@/domain/billing/billing-notices';
import {
  billingToday,
  dateToBillingDay,
  invoiceIssueOn,
  storePausesOn,
  storePauseStartsOn,
  type BillingDay,
} from '@/domain/billing/invoice-dates';
import { resolveStoreBillingStatus } from '@/domain/billing/store-billing-status';
import { subscriptionAccessEndsAt } from '@/domain/billing/subscription';
import { requireTenantRole } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { NotFoundError } from '@/server/errors';
import {
  getBillingSettings,
  toAutoPause,
  toBillingDay,
} from '@/server/services/store-billing-transaction';

// O que o dono vê da cobrança do PedidoLocal. Só o proprietário lê, e sempre
// dentro do próprio estabelecimento: o ID que vem do endereço não prova nada.

const INVOICES_LIMIT = 24;

const invoiceSelect = {
  id: true,
  status: true,
  periodKey: true,
  description: true,
  amountCents: true,
  dueOn: true,
  extendedUntil: true,
  reportedAt: true,
  paidOn: true,
} as const;

function toOwnerInvoice<T extends { dueOn: Date; extendedUntil: Date | null; paidOn: Date | null }>(
  invoice: T,
) {
  return {
    ...invoice,
    dueOn: dateToBillingDay(invoice.dueOn),
    extendedUntil: toBillingDay(invoice.extendedUntil),
    paidOn: toBillingDay(invoice.paidOn),
  };
}

export async function getOwnerBilling(storeId: string, now = new Date()) {
  const session = await requireTenantRole('OWNER');
  const db = getDb();
  const today = billingToday(now);
  const store = await db.store.findFirst({
    where: { id: storeId, tenantId: session.tenantId },
    select: {
      name: true,
      subscription: {
        select: {
          billingSituation: true,
          agreedPriceCents: true,
          trialStartsOn: true,
          trialEndsOn: true,
          nextDueOn: true,
          trialEndsAt: true,
          paidThrough: true,
          plan: { select: { name: true, monthlyPriceCents: true } },
        },
      },
      invoices: {
        orderBy: [{ dueOn: 'desc' }, { createdAt: 'desc' }],
        take: INVOICES_LIMIT,
        select: invoiceSelect,
      },
    },
  });
  if (!store) throw new NotFoundError('Loja');

  const { subscription } = store;
  const invoices = store.invoices.map(toOwnerInvoice);
  const situation = subscription?.billingSituation ?? 'EXEMPT';
  const trialEndsOn = toBillingDay(subscription?.trialEndsOn ?? null);
  const nextDueOn = toBillingDay(subscription?.nextDueOn ?? null);
  const settings = situation === 'EXEMPT' ? null : await getBillingSettings(db);
  const legacyEnd = subscriptionAccessEndsAt(subscription);
  const guaranteedUntil: BillingDay | null = legacyEnd ? billingToday(legacyEnd) : null;

  return {
    today,
    storeName: store.name,
    situation,
    status: resolveStoreBillingStatus({ situation, trialEndsOn, nextDueOn, invoices }, today),
    trialStartsOn: toBillingDay(subscription?.trialStartsOn ?? null),
    trialEndsOn,
    nextDueOn,
    /** Dia em que a próxima fatura aparece para o dono. */
    nextInvoiceOn: settings && nextDueOn ? invoiceIssueOn(nextDueOn, trialEndsOn, settings) : null,
    /** Teste ou período pago do modelo anterior, que a loja isenta não perde. */
    guaranteedUntil: guaranteedUntil && guaranteedUntil >= today ? guaranteedUntil : null,
    planName: subscription?.plan?.name ?? null,
    priceCents: subscription?.agreedPriceCents ?? subscription?.plan?.monthlyPriceCents ?? null,
    invoices,
  };
}

export type OwnerBilling = Awaited<ReturnType<typeof getOwnerBilling>>;
export type OwnerInvoice = OwnerBilling['invoices'][number];

export async function getOwnerInvoice(invoiceId: string, now = new Date()) {
  const session = await requireTenantRole('OWNER');
  const db = getDb();
  const invoice = await db.storeInvoice.findFirst({
    where: { id: invoiceId, tenantId: session.tenantId },
    select: {
      ...invoiceSelect,
      store: { select: { name: true } },
      events: {
        where: { type: { in: ['PAYMENT_REPORTED', 'PAYMENT_NOT_FOUND', 'PAYMENT_UNDONE'] } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { type: true },
      },
    },
  });
  if (!invoice) throw new NotFoundError('Fatura');
  const { store, events, ...rest } = invoice;
  const open = invoice.status === 'PENDING' || invoice.status === 'IN_REVIEW';
  // A chave só sai do servidor quando há o que pagar.
  const settings = open ? await getBillingSettings(db) : null;
  return {
    today: billingToday(now),
    storeName: store.name,
    invoice: toOwnerInvoice(rest),
    paymentNotFound: invoice.status === 'PENDING' && events[0]?.type === 'PAYMENT_NOT_FOUND',
    pix:
      settings?.pixKey && settings.pixRecipientName
        ? { key: settings.pixKey, recipientName: settings.pixRecipientName }
        : null,
  };
}

/** Aviso da cobrança para o dono no painel; `null` = nada a avisar. */
export async function getOwnerBillingNotice(storeId: string, now = new Date()) {
  const session = await requireTenantRole('OWNER');
  const db = getDb();
  const today = billingToday(now);
  const store = await db.store.findFirst({
    where: { id: storeId, tenantId: session.tenantId },
    select: {
      name: true,
      subscription: {
        select: { billingSituation: true, trialEndsOn: true, nextDueOn: true, pausesOn: true },
      },
      invoices: {
        where: { status: 'PENDING' },
        orderBy: { dueOn: 'asc' },
        select: {
          ...invoiceSelect,
          events: {
            where: { type: { in: ['PAYMENT_REPORTED', 'PAYMENT_NOT_FOUND', 'PAYMENT_UNDONE'] } },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { type: true },
          },
        },
      },
    },
  });
  if (!store) throw new NotFoundError('Loja');
  const { subscription } = store;
  const pausesOn = toBillingDay(subscription?.pausesOn ?? null);
  const settings = pausesOn ? await getBillingSettings(db) : null;
  const pauseOf = (invoice: OwnerInvoice) =>
    (settings && storePausesOn([invoice], settings)) ?? invoice.dueOn;
  const invoices = store.invoices
    .map(({ events, ...invoice }) => ({
      ...toOwnerInvoice(invoice),
      notFound: events[0]?.type === 'PAYMENT_NOT_FOUND',
    }))
    .sort((a, b) => pauseOf(a).localeCompare(pauseOf(b)));
  const inTrial = subscription?.billingSituation === 'TRIAL';
  const trialEndsOn = inTrial ? toBillingDay(subscription.trialEndsOn) : null;
  const notice = resolveOwnerNotice(
    {
      trialEndsOn,
      pauseStartsOn: settings ? storePauseStartsOn(pausesOn, toAutoPause(settings)) : null,
      invoices,
    },
    today,
  );
  if (!notice) return null;
  return {
    ...notice,
    ...billingNoticeCopy(notice.kind, {
      today,
      invoice: notice.invoice,
      trialEndsOn,
      nextDueOn: toBillingDay(subscription?.nextDueOn ?? null),
    }),
    today,
    storeName: store.name,
  };
}
