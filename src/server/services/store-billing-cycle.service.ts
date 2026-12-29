import 'server-only';

import type { Prisma } from '@prisma/client';

import {
  billingPushCopy,
  NOTICE_HOURS,
  overdueNoticeWindow,
  trialNoticeWindow,
  type BillingNoticeKind,
  type NoticeInvoice,
} from '@/domain/billing/billing-notices';
import {
  addBillingDays,
  BILLING_TIME_ZONE,
  billingDayToDate,
  billingToday,
  dateToBillingDay,
  invoiceDueOnWhenIssued,
  invoiceIssueOn,
  invoicePeriodKey,
  nextMonthlyDueOn,
  storePauseStartsOn,
  type BillingDay,
} from '@/domain/billing/invoice-dates';
import { storeLocalDateTime } from '@/features/stores/availability';
import { buildMerchantBillingNotification } from '@/lib/web-push/merchant-notification';
import { getDb } from '@/server/database/client';
import { memberTenantAccess } from '@/server/permissions';
import {
  changeStoreBilling,
  getBillingSettings,
  recordBillingEvent,
  toAutoPause,
  toBillingDay,
  type BillingNoticeEventType,
  type StoreScope,
} from '@/server/services/store-billing-transaction';
import { getPushPreferences } from '@/server/services/notification-preferences.service';
import { areStoreNotificationsEnabled } from '@/server/services/store-notification.service';
import { isStoreStaffPushAssociationAuthorized } from '@/server/services/store-staff-push-access';
import { revokeWebPushSubscription } from '@/server/services/web-push-revocation.service';
import {
  sendWebPushNotification,
  webPushFailure,
  type WebPushSenderConfig,
} from '@/server/services/web-push-sender';

// =============================================================================
// Tarefa agendada da cobrança: cria as faturas do mês e avisa os donos
// =============================================================================
//
// Trabalha em lotes pequenos e pode rodar quantas vezes for: a fatura do mês é
// única no banco e cada aviso tem uma chave que não repete. A pausa NÃO depende
// desta tarefa; ela é decidida pela data na hora de cada pedido.

const INVOICE_BATCH = 50;
const NOTICE_BATCH = 20;
const CANDIDATE_LIMIT = 500;
/** Ninguém é acordado por uma cobrança. */
const NOT_FOUND_WINDOW_MS = 24 * 60 * 60_000;

type Settings = Awaited<ReturnType<typeof getBillingSettings>>;

/** Unidade desativada ou estabelecimento suspenso não recebe fatura nova. */
const operatingStore = {
  isActive: true,
  tenant: { status: 'ACTIVE' },
} satisfies Prisma.StoreWhereInput;

/**
 * Cria a fatura do período, se já for a hora. Mês que ficou para trás (faltava
 * preço, loja suspensa) não é cobrado depois: nunca saem duas de uma vez.
 */
async function issueStoreInvoice(scope: StoreScope, today: BillingDay) {
  return changeStoreBilling(scope, async (tx) => {
    // Tudo é lido de novo depois da trava: outra execução pode ter criado.
    const settings = await getBillingSettings(tx);
    const subscription = await tx.storeSubscription.findUniqueOrThrow({
      where: { storeId: scope.storeId },
      include: { plan: { select: { monthlyPriceCents: true } } },
    });
    const { nextDueOn, billingDay, billingSituation } = subscription;
    const amountCents = subscription.agreedPriceCents ?? subscription.plan?.monthlyPriceCents;
    if (billingSituation === 'EXEMPT' || !nextDueOn || !billingDay || !amountCents) return false;
    if (!settings.pixKey || !settings.pixRecipientName) return false;

    let dueOn = dateToBillingDay(nextDueOn);
    if (invoiceIssueOn(dueOn, toBillingDay(subscription.trialEndsOn), settings) > today) {
      return false;
    }
    const skipped: string[] = [];
    let following = nextMonthlyDueOn(dueOn, billingDay);
    while (invoiceIssueOn(following, null, settings) <= today) {
      skipped.push(invoicePeriodKey(dueOn));
      dueOn = following;
      following = nextMonthlyDueOn(dueOn, billingDay);
    }

    const periodKey = invoicePeriodKey(dueOn);
    const existing = await tx.storeInvoice.findUnique({
      where: { storeId_periodKey: { storeId: scope.storeId, periodKey } },
      select: { id: true },
    });
    if (!existing) {
      const invoiceDueOn = invoiceDueOnWhenIssued(dueOn, today, settings);
      const invoice = await tx.storeInvoice.create({
        data: {
          ...scope,
          kind: 'MONTHLY',
          periodKey,
          amountCents,
          dueOn: billingDayToDate(invoiceDueOn),
        },
      });
      await recordBillingEvent(tx, scope, {
        type: 'INVOICE_CREATED',
        actorId: null,
        invoiceId: invoice.id,
        metadata: { kind: 'MONTHLY', amountCents, dueOn: invoiceDueOn, skipped },
      });
    }
    await tx.storeSubscription.update({
      where: { storeId: scope.storeId },
      data: { billingSituation: 'ACTIVE', nextDueOn: billingDayToDate(following) },
    });
    return !existing;
  });
}

async function issueDueInvoices(settings: Settings, today: BillingDay) {
  if (!settings.pixKey || !settings.pixRecipientName) return { created: 0, failed: 0 };
  // Só lojas prontas para a fatura: as sem valor não podem ocupar o lote.
  const due = await getDb().storeSubscription.findMany({
    where: {
      billingSituation: { in: ['TRIAL', 'ACTIVE'] },
      nextDueOn: { lte: billingDayToDate(addBillingDays(today, settings.invoiceLeadDays)) },
      AND: [
        { OR: [{ trialEndsOn: null }, { trialEndsOn: { lte: billingDayToDate(today) } }] },
        {
          OR: [{ agreedPriceCents: { not: null } }, { plan: { monthlyPriceCents: { not: null } } }],
        },
      ],
      store: operatingStore,
    },
    orderBy: { nextDueOn: 'asc' },
    take: INVOICE_BATCH,
    select: { tenantId: true, storeId: true },
  });
  let created = 0;
  let failed = 0;
  for (const { tenantId, storeId } of due) {
    try {
      if (await issueStoreInvoice({ tenantId, storeId }, today)) created += 1;
    } catch (error) {
      // Uma loja com problema não segura a fatura das outras.
      failed += 1;
      console.error('[STORE_BILLING_INVOICE_FAILED]', {
        storeId,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
  return { created, failed };
}

interface PendingNotice extends StoreScope {
  kind: Exclude<BillingNoticeKind, 'PAUSED'>;
  dedupeKey: string;
  invoice: NoticeInvoice | null;
  trialEndsOn?: BillingDay | null;
  nextDueOn?: BillingDay | null;
}

const noticeInvoiceSelect = {
  id: true,
  tenantId: true,
  storeId: true,
  periodKey: true,
  description: true,
  amountCents: true,
  dueOn: true,
  extendedUntil: true,
} satisfies Prisma.StoreInvoiceSelect;

type InvoiceRow = Prisma.StoreInvoiceGetPayload<{ select: typeof noticeInvoiceSelect }>;

function toNoticeInvoice(row: InvoiceRow): NoticeInvoice {
  return {
    id: row.id,
    periodKey: row.periodKey,
    description: row.description,
    amountCents: row.amountCents,
    dueOn: dateToBillingDay(row.dueOn),
    extendedUntil: toBillingDay(row.extendedUntil),
  };
}

async function findPaymentNotFoundNotices(now: Date): Promise<PendingNotice[]> {
  const events = await getDb().storeBillingEvent.findMany({
    where: {
      type: 'PAYMENT_NOT_FOUND',
      createdAt: { gte: new Date(now.getTime() - NOT_FOUND_WINDOW_MS) },
      invoice: { status: 'PENDING' },
    },
    orderBy: { createdAt: 'asc' },
    take: CANDIDATE_LIMIT,
    select: {
      id: true,
      tenantId: true,
      storeId: true,
      invoice: { select: noticeInvoiceSelect },
    },
  });
  return events.map(({ id, tenantId, storeId, invoice }) => ({
    kind: 'PAYMENT_NOT_FOUND',
    dedupeKey: `not-found:${id}`,
    tenantId,
    storeId,
    invoice: invoice ? toNoticeInvoice(invoice) : null,
  }));
}

async function findPauseNotices(settings: Settings, today: BillingDay): Promise<PendingNotice[]> {
  const autoPause = toAutoPause(settings);
  if (!autoPause.enabled) return [];
  const tomorrow = addBillingDays(today, 1);
  const stores = await getDb().storeSubscription.findMany({
    where: { pausesOn: { not: null, lte: billingDayToDate(tomorrow) } },
    orderBy: { pausesOn: 'desc' },
    take: CANDIDATE_LIMIT,
    select: {
      tenantId: true,
      storeId: true,
      pausesOn: true,
      store: {
        select: {
          invoices: {
            where: { status: 'PENDING' },
            orderBy: { dueOn: 'asc' },
            take: 1,
            select: noticeInvoiceSelect,
          },
        },
      },
    },
  });
  return stores.flatMap(({ tenantId, storeId, pausesOn, store }) => {
    const invoice = store.invoices[0];
    if (!invoice || storePauseStartsOn(toBillingDay(pausesOn), autoPause) !== tomorrow) return [];
    return {
      kind: 'PAUSE_TOMORROW' as const,
      dedupeKey: `pause:${storeId}:${tomorrow}`,
      tenantId,
      storeId,
      invoice: toNoticeInvoice(invoice),
    };
  });
}

async function findInvoiceNotices(today: BillingDay): Promise<PendingNotice[]> {
  const overdue = overdueNoticeWindow(today);
  const day = billingDayToDate(today);
  const invoices = await getDb().storeInvoice.findMany({
    where: {
      status: 'PENDING',
      OR: [
        { dueOn: day },
        {
          dueOn: { gte: billingDayToDate(overdue.from), lte: billingDayToDate(overdue.to) },
          // Quem ganhou prazo não recebe cobrança de atraso no meio dele.
          OR: [{ extendedUntil: null }, { extendedUntil: { lt: day } }],
        },
      ],
    },
    orderBy: { dueOn: 'asc' },
    take: CANDIDATE_LIMIT,
    select: noticeInvoiceSelect,
  });
  return invoices.map((row) => {
    const kind = dateToBillingDay(row.dueOn) === today ? 'DUE_TODAY' : 'OVERDUE';
    return {
      kind,
      dedupeKey: `${kind === 'DUE_TODAY' ? 'due' : 'overdue'}:${row.id}`,
      tenantId: row.tenantId,
      storeId: row.storeId,
      invoice: toNoticeInvoice(row),
    };
  });
}

async function findTrialNotices(today: BillingDay): Promise<PendingNotice[]> {
  const trial = trialNoticeWindow(today);
  const stores = await getDb().storeSubscription.findMany({
    where: {
      billingSituation: 'TRIAL',
      trialEndsOn: { gte: billingDayToDate(trial.from), lte: billingDayToDate(trial.to) },
    },
    orderBy: { trialEndsOn: 'asc' },
    take: CANDIDATE_LIMIT,
    select: { tenantId: true, storeId: true, trialEndsOn: true, nextDueOn: true },
  });
  return stores.map((store) => {
    const trialEndsOn = toBillingDay(store.trialEndsOn);
    return {
      kind: 'TRIAL_ENDING',
      // Teste prolongado tem outro fim, então avisa de novo.
      dedupeKey: `trial:${store.storeId}:${trialEndsOn}`,
      tenantId: store.tenantId,
      storeId: store.storeId,
      invoice: null,
      trialEndsOn,
      nextDueOn: toBillingDay(store.nextDueOn),
    };
  });
}

/** Aparelhos do proprietário que já recebem avisos de pedido desta loja. */
async function sendToOwner(
  config: WebPushSenderConfig,
  notice: PendingNotice,
  today: BillingDay,
  now: Date,
) {
  const db = getDb();
  const associations = await db.storeStaffPushSubscription.findMany({
    where: { tenantId: notice.tenantId, storeId: notice.storeId, disabledAt: null },
    include: {
      membership: { include: { tenant: true, user: true } },
      store: true,
      subscription: true,
    },
  });
  const byDevice = new Map(
    associations
      .filter(
        (association) =>
          isStoreStaffPushAssociationAuthorized(association, now) &&
          memberTenantAccess(association.membership).tenantRole === 'OWNER',
      )
      .map((association) => [association.webPushSubscriptionId, association]),
  );
  const copy = billingPushCopy(notice.kind, { ...notice, today });
  let sent = 0;
  for (const association of byDevice.values()) {
    if (areStoreNotificationsEnabled() && !(await getPushPreferences(association, db)).billing) {
      continue;
    }
    const { subscription } = association;
    const notification = buildMerchantBillingNotification({
      origin: subscription.origin,
      storeId: notice.storeId,
      storeName: association.store.name,
      invoiceId: notice.invoice?.id ?? null,
      ...copy,
    });
    try {
      await sendWebPushNotification(config, {
        endpoint: subscription.endpoint,
        p256dh: subscription.p256dh,
        auth: subscription.auth,
        payload: notification.payload,
        topic: notification.topic,
        ttlSeconds: 12 * 60 * 60,
        urgency: 'normal',
      });
      sent += 1;
    } catch (error) {
      const failure = webPushFailure(error);
      if (failure.revoked) {
        await revokeWebPushSubscription(
          db,
          association.webPushSubscriptionId,
          `push_${failure.statusCode}`,
          failure.statusCode,
        );
      }
      console.warn('[STORE_BILLING_NOTICE_REJECTED]', {
        storeId: notice.storeId,
        statusCode: failure.statusCode ?? null,
      });
    }
  }
  return sent;
}

async function sendNotices(
  settings: Settings,
  config: WebPushSenderConfig,
  today: BillingDay,
  now: Date,
) {
  const { time } = storeLocalDateTime(now, BILLING_TIME_ZONE);
  const daytime = time >= NOTICE_HOURS.from && time < NOTICE_HOURS.until;
  // Em sequência e do mais urgente ao menos urgente: o lote é curto.
  // Com a central ligada, a fatura e o teste já tocam pelo aviso do sininho; a pausa de
  // amanhã não está lá e continua saindo por aqui.
  const inCenter = areStoreNotificationsEnabled();
  const candidates = inCenter ? [] : await findPaymentNotFoundNotices(now);
  if (daytime && inCenter) {
    candidates.push(...(await findPauseNotices(settings, today)));
  } else if (daytime) {
    candidates.push(
      ...(await findPauseNotices(settings, today)),
      ...(await findInvoiceNotices(today)),
      ...(await findTrialNotices(today)),
    );
  }
  if (candidates.length === 0) return { notified: 0, sent: 0 };

  const db = getDb();
  const done = new Set(
    (
      await db.storeBillingEvent.findMany({
        where: { dedupeKey: { in: candidates.map(({ dedupeKey }) => dedupeKey) } },
        select: { dedupeKey: true },
      })
    ).map(({ dedupeKey }) => dedupeKey),
  );
  let notified = 0;
  let sent = 0;
  for (const notice of candidates.filter(({ dedupeKey }) => !done.has(dedupeKey))) {
    if (notified >= NOTICE_BATCH) break;
    // A marca vem antes do envio: duas execuções juntas não avisam duas vezes.
    const claim = await db.storeBillingEvent.createMany({
      data: {
        tenantId: notice.tenantId,
        storeId: notice.storeId,
        invoiceId: notice.invoice?.id,
        type: `NOTICE_${notice.kind}` satisfies BillingNoticeEventType,
        dedupeKey: notice.dedupeKey,
      },
      skipDuplicates: true,
    });
    if (claim.count === 0) continue;
    notified += 1;
    const devices = await sendToOwner(config, notice, today, now);
    sent += devices;
    await db.storeBillingEvent.update({
      where: { dedupeKey: notice.dedupeKey },
      data: { metadata: { devices } },
    });
  }
  return { notified, sent };
}

/** Sem `push`, só cria as faturas; os avisos continuam aparecendo no painel. */
export async function runStoreBillingCycle(push: WebPushSenderConfig | null, now = new Date()) {
  const today = billingToday(now);
  const settings = await getBillingSettings(getDb());
  const invoices = await issueDueInvoices(settings, today);
  const notices = push ? await sendNotices(settings, push, today, now) : { notified: 0, sent: 0 };
  return { ...invoices, ...notices };
}
