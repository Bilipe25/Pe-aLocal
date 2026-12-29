import 'server-only';

import type { Prisma, PrismaClient } from '@prisma/client';

import { billingNoticeCopy, trialNoticeWindow } from '@/domain/billing/billing-notices';
import {
  addBillingDays,
  billingDayToDate,
  billingToday,
  dateToBillingDay,
  type BillingDay,
} from '@/domain/billing/invoice-dates';
import { asksForReply } from '@/domain/notifications/pendings';
import { formatBillingDay, invoiceTitle } from '@/domain/billing/store-billing-status';
import { formatCurrency } from '@/lib/utils';
import { getDb } from '@/server/database/client';
import {
  areStoreNotificationsEnabled,
  type NotificationScope,
} from '@/server/services/store-notification.service';
import {
  REVIEW_REPLY_ENTITY,
  syncPendingReviewsNotice,
} from '@/server/services/store-pendings.service';
import {
  publishMissing,
  RECENT_MS,
  reconcileNotifications,
  type DesiredNotification,
} from '@/server/services/store-notification-sync.service';

// =============================================================================
// Avisos de cobrança, avaliações, equipe e fechamento do dia
// =============================================================================
//
// Cada função serve a dois usos: logo depois de gravar (uma loja, uma fatura…) e
// na varredura (todas as lojas), que recolhe o que tiver se perdido.

type Db = PrismaClient | Prisma.TransactionClient;

/** Decisão do lojista: "perto de vencer" começa 3 dias antes. */
const DUE_SOON_DAYS = 3;
const SWEEP_LIMIT = 500;

const invoiceSelect = {
  id: true,
  tenantId: true,
  storeId: true,
  periodKey: true,
  description: true,
  amountCents: true,
  dueOn: true,
  extendedUntil: true,
  createdAt: true,
  events: {
    where: { type: { in: ['PAYMENT_NOT_FOUND', 'PAYMENT_UNDONE'] } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 1,
    select: { id: true, type: true },
  },
} satisfies Prisma.StoreInvoiceSelect;

type InvoiceRow = Prisma.StoreInvoiceGetPayload<{ select: typeof invoiceSelect }>;

/** Um aviso por fatura, que muda de texto conforme a data. Sem "faltam N dias", que mudaria todo dia. */
export function invoiceNotification(row: InvoiceRow, today: BillingDay, now: Date) {
  const invoice = {
    id: row.id,
    periodKey: row.periodKey,
    description: row.description,
    amountCents: row.amountCents,
    dueOn: dateToBillingDay(row.dueOn),
    extendedUntil: row.extendedUntil ? dateToBillingDay(row.extendedUntil) : null,
  };
  const { dueOn, extendedUntil } = invoice;
  const label = `${invoiceTitle(invoice)}: ${formatCurrency(invoice.amountCents)}`;
  const [returned] = row.events;

  let copy: { title: string; body: string };
  let isFirstPhase = false;
  if (returned?.type === 'PAYMENT_NOT_FOUND') {
    copy = billingNoticeCopy('PAYMENT_NOT_FOUND', { today, invoice });
  } else if (dueOn <= today && extendedUntil && extendedUntil >= today) {
    copy = {
      title: 'Sua fatura tem um novo prazo',
      body: `${label}. Pague até ${formatBillingDay(extendedUntil, today)}.`,
    };
  } else if (dueOn < today) {
    copy = billingNoticeCopy('OVERDUE', { today, invoice });
  } else if (dueOn === today) {
    copy = billingNoticeCopy('DUE_TODAY', { today, invoice });
  } else {
    const soon = dueOn <= addBillingDays(today, DUE_SOON_DAYS);
    isFirstPhase = !soon;
    copy = {
      title: soon ? 'Sua fatura está perto de vencer' : 'Sua fatura chegou',
      body: `${label}. Vence em ${formatBillingDay(dueOn, today)}.`,
    };
  }
  return {
    tenantId: row.tenantId,
    storeId: row.storeId,
    kind: 'INVOICE',
    // Aviso resolvido não volta: a fatura que voltou a ficar pendente ganha outro.
    dedupeKey: `invoice:${row.id}${returned ? `:${returned.id}` : ''}`,
    refId: row.id,
    occurredAt: isFirstPhase ? row.createdAt : now,
    update: true,
    ...copy,
  } satisfies DesiredNotification;
}

/** Faturas pendentes, pagas há pouco e teste acabando. Sem `scope`, todas as lojas. */
export async function syncBillingNotifications(
  db: Db,
  scope: NotificationScope | null,
  now = new Date(),
): Promise<Set<string>> {
  const today = billingToday(now);
  const where = scope ? { tenantId: scope.tenantId, storeId: scope.storeId } : {};
  const pending = await db.storeInvoice.findMany({
    where: { ...where, status: 'PENDING' },
    orderBy: { dueOn: 'asc' },
    select: invoiceSelect,
  });
  const changed = await reconcileNotifications(
    db,
    { ...where, kind: 'INVOICE' },
    pending.map((row) => invoiceNotification(row, today, now)),
  );

  const trial = trialNoticeWindow(today);
  const trials = await db.storeSubscription.findMany({
    where: {
      ...where,
      billingSituation: 'TRIAL',
      trialEndsOn: { gte: billingDayToDate(trial.from), lte: billingDayToDate(trial.to) },
    },
    select: { tenantId: true, storeId: true, trialEndsOn: true, nextDueOn: true },
  });
  const trialChanges = await reconcileNotifications(
    db,
    { ...where, kind: 'TRIAL_ENDING' },
    trials.map((row) => {
      const endsOn = dateToBillingDay(row.trialEndsOn!);
      const firstDue = row.nextDueOn
        ? ` A primeira fatura vence em ${formatBillingDay(dateToBillingDay(row.nextDueOn), today)}.`
        : '';
      return {
        tenantId: row.tenantId,
        storeId: row.storeId,
        kind: 'TRIAL_ENDING',
        // Teste prolongado tem outro fim, então avisa de novo.
        dedupeKey: `trial:${row.storeId}:${endsOn}`,
        title: 'Seu teste grátis está acabando',
        body: `Ele termina em ${formatBillingDay(endsOn, today)}.${firstDue}`,
        occurredAt: now,
      };
    }),
  );

  const confirmations = await db.storeBillingEvent.findMany({
    where: {
      ...where,
      type: 'PAYMENT_CONFIRMED',
      createdAt: { gte: new Date(now.getTime() - RECENT_MS) },
      invoice: { is: { status: 'PAID' } },
    },
    orderBy: { createdAt: 'desc' },
    take: SWEEP_LIMIT,
    select: {
      id: true,
      tenantId: true,
      storeId: true,
      createdAt: true,
      invoice: {
        select: { id: true, periodKey: true, description: true, amountCents: true },
      },
    },
  });
  const paidChanges = await publishMissing(
    db,
    confirmations.flatMap(({ id, tenantId, storeId, createdAt, invoice }) =>
      invoice
        ? [
            {
              tenantId,
              storeId,
              kind: 'INVOICE_PAID' as const,
              dedupeKey: `invoice-paid:${id}`,
              title: 'Pagamento da fatura confirmado',
              body: `${invoiceTitle(invoice)}: ${formatCurrency(invoice.amountCents)}.`,
              refId: invoice.id,
              occurredAt: createdAt,
            },
          ]
        : [],
    ),
  );
  return new Set([...changed, ...trialChanges, ...paidChanges]);
}

/** Avaliações novas e, das que pediam resposta, as que já foram respondidas. */
export async function syncReviewNotifications(
  db: Db,
  scope: (NotificationScope & { orderId: string }) | null,
  now = new Date(),
): Promise<Set<string>> {
  const where = scope ?? {};
  const reviews = await db.orderReview.findMany({
    where: { ...where, createdAt: { gte: new Date(now.getTime() - RECENT_MS) } },
    orderBy: { createdAt: 'desc' },
    take: SWEEP_LIMIT,
    select: {
      id: true,
      tenantId: true,
      storeId: true,
      orderId: true,
      rating: true,
      comment: true,
      createdAt: true,
      order: { select: { orderNumber: true } },
    },
  });
  const changed = await publishMissing(
    db,
    reviews.map((review) => ({
      tenantId: review.tenantId,
      storeId: review.storeId,
      kind: asksForReply(review) ? 'REVIEW_LOW' : 'REVIEW',
      dedupeKey: `review:${review.id}`,
      title: `Avaliação de ${review.rating} ${review.rating === 1 ? 'estrela' : 'estrelas'} no pedido #${review.order.orderNumber}`,
      body: review.comment,
      refId: review.orderId,
      occurredAt: review.createdAt,
    })),
  );

  const open = await db.storeNotification.findMany({
    where: {
      kind: 'REVIEW_LOW',
      resolvedAt: null,
      ...(scope ? { storeId: scope.storeId, refId: scope.orderId } : {}),
    },
    orderBy: { occurredAt: 'desc' },
    take: SWEEP_LIMIT,
    select: { id: true, storeId: true, refId: true },
  });
  const answered = new Set(
    open.length === 0
      ? []
      : (
          await db.auditLog.findMany({
            where: {
              storeId: { in: [...new Set(open.map((row) => row.storeId))] },
              entity: REVIEW_REPLY_ENTITY,
              action: 'UPDATE',
              entityId: { in: open.flatMap((row) => (row.refId ? [row.refId] : [])) },
            },
            select: { entityId: true },
          })
        ).map((mark) => mark.entityId),
  );
  const done = open.filter((row) => answered.has(row.refId));
  if (done.length > 0) {
    await db.storeNotification.updateMany({
      where: { id: { in: done.map((row) => row.id) }, resolvedAt: null },
      data: { resolvedAt: now, resolvedReason: 'done' },
    });
    for (const row of done) changed.add(row.storeId);
  }
  for (const storeId of await syncPendingReviewsNotice(db, scope, now)) changed.add(storeId);
  return changed;
}

/** O acesso é do estabelecimento: o aviso aparece em cada loja ativa dele. */
export async function syncInviteNotifications(
  db: Db,
  tenantId: string | null,
  now = new Date(),
): Promise<Set<string>> {
  const invites = await db.teamInvite.findMany({
    where: {
      ...(tenantId ? { tenantId } : {}),
      acceptedAt: { gte: new Date(now.getTime() - RECENT_MS) },
      tenant: { status: 'ACTIVE' },
    },
    orderBy: { acceptedAt: 'desc' },
    take: SWEEP_LIMIT,
    select: {
      id: true,
      tenantId: true,
      name: true,
      acceptedAt: true,
      member: { select: { createdAt: true } },
      tenant: { select: { stores: { where: { isActive: true }, select: { id: true } } } },
    },
  });
  return publishMissing(
    db,
    invites
      // Quem já era da equipe só trocou o PIN: não é alguém novo.
      .filter(
        ({ acceptedAt, member }) =>
          member && Math.abs(member.createdAt.getTime() - acceptedAt!.getTime()) < 5 * 60_000,
      )
      .flatMap((invite) =>
        invite.tenant.stores.map((store) => ({
          tenantId: invite.tenantId,
          storeId: store.id,
          kind: 'INVITE_ACCEPTED' as const,
          dedupeKey: `invite:${invite.id}`,
          title: `${invite.name.slice(0, 60)} entrou na equipe`,
          body: 'O convite foi aceito e o PIN já está criado.',
          refId: invite.id,
          occurredAt: invite.acceptedAt!,
        })),
      ),
  );
}

/** Só o dia esquecido mais recente vira aviso; fechar qualquer um encerra o dele. */
export async function syncClosingNotifications(
  db: Db,
  scope: NotificationScope,
  forgotten: string[],
): Promise<Set<string>> {
  const open = await db.storeNotification.findMany({
    where: { ...scope, kind: 'DAY_NOT_CLOSED', resolvedAt: null },
    select: { refId: true },
  });
  const known = new Set(open.map((row) => row.refId));
  return reconcileNotifications(
    db,
    { ...scope, kind: 'DAY_NOT_CLOSED' },
    forgotten
      .filter((date, index) => index === 0 || known.has(date))
      .map((date) => ({
        ...scope,
        kind: 'DAY_NOT_CLOSED',
        dedupeKey: `day-open:${scope.storeId}:${date}`,
        title: `O dia ${date.slice(8, 10)}/${date.slice(5, 7)} ficou sem fechar`,
        body: 'Conte o dinheiro daquele dia e feche. O dia de hoje continua normal.',
        refId: date,
      })),
  );
}

/**
 * Para as telas do site, logo depois de gravar. O que a pessoa fez já está salvo:
 * falha aqui não vira erro para ela, e a varredura corrige depois.
 */
export async function notifyAfterCommit(sync: (db: Db) => Promise<Set<string>>) {
  if (!areStoreNotificationsEnabled()) return;
  try {
    const stores = await sync(getDb());
    if (stores.size === 0) return;
    const { triggerNotificationsChanged } = await import('@/lib/pusher/server');
    await Promise.all([...stores].map((storeId) => triggerNotificationsChanged(storeId)));
  } catch (error) {
    console.error('[STORE_NOTIFICATION_SYNC_FAILED]', {
      error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
    });
  }
}
