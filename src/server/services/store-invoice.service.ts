import 'server-only';

import type { StoreInvoice, StoreInvoicePaymentMethod } from '@prisma/client';

import {
  addBillingDays,
  billingDayToDate,
  billingToday,
  dateToBillingDay,
  extensionAfterRejection,
  storePausesOn,
  type BillingDay,
} from '@/domain/billing/invoice-dates';
import {
  confirmInvoiceSchema,
  extendInvoiceSchema,
  extraInvoiceSchema,
  invoiceReasonSchema,
} from '@/schemas/store-billing';
import { requireSuperAdmin, requireTenantRole } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, NotFoundError, ValidationError } from '@/server/errors';
import {
  changeStoreBilling,
  getBillingSettings,
  parseBillingInput,
  recordBillingEvent,
  toBillingDay,
  type BillingTx,
  type StoreScope,
} from '@/server/services/store-billing-transaction';
import {
  notifyAfterCommit,
  syncBillingNotifications,
} from '@/server/services/store-notification-sources.service';

// =============================================================================
// Faturas do PedidoLocal para as lojas
// =============================================================================
//
// Não tem relação com o Pix que o cliente paga para a loja. O dono só avisa que
// pagou; confirmar, recusar, dar prazo, cancelar e desfazer é do Super Admin.

export interface InvoiceChange extends StoreScope {
  invoiceId: string;
  status: StoreInvoice['status'];
}

async function changeInvoice(
  invoiceId: string,
  tenantId: string | null,
  change: (tx: BillingTx, invoice: StoreInvoice) => Promise<StoreInvoice>,
): Promise<InvoiceChange> {
  const scope = await getDb().storeInvoice.findFirst({
    where: { id: invoiceId, ...(tenantId ? { tenantId } : {}) },
    select: { tenantId: true, storeId: true },
  });
  if (!scope) throw new NotFoundError('Fatura');
  const { status } = await changeStoreBilling(scope, async (tx) =>
    // Lida de novo depois da trava: outra pessoa pode ter acabado de mudar.
    change(tx, await tx.storeInvoice.findUniqueOrThrow({ where: { id: invoiceId } })),
  );
  await notifyAfterCommit((db) => syncBillingNotifications(db, scope));
  return { ...scope, invoiceId, status };
}

/**
 * Único lugar que marca uma fatura como paga. Não confere quem chama: hoje é o
 * botão do Super Admin (`markInvoicePaid`); no futuro, o aviso de pagamento
 * automático, que deve conferir a assinatura e o valor antes de chamar.
 * Repetir a confirmação não muda nada nem duplica o histórico.
 */
export async function confirmInvoicePayment(
  invoiceId: string,
  payment: {
    paidOn: BillingDay;
    paymentMethod: StoreInvoicePaymentMethod;
    confirmedById: string | null;
    external?: { provider: string; paymentId: string };
  },
  now = new Date(),
): Promise<InvoiceChange> {
  return changeInvoice(invoiceId, null, async (tx, invoice) => {
    if (invoice.status === 'PAID') return invoice;
    if (invoice.status === 'CANCELLED') {
      throw new BusinessRuleError('Esta fatura foi cancelada e não pode ser marcada como paga.');
    }
    const updated = await tx.storeInvoice.update({
      where: { id: invoiceId },
      data: {
        status: 'PAID',
        paidOn: billingDayToDate(payment.paidOn),
        paymentMethod: payment.paymentMethod,
        confirmedAt: now,
        confirmedById: payment.confirmedById,
        externalProvider: payment.external?.provider,
        externalPaymentId: payment.external?.paymentId,
        version: { increment: 1 },
      },
    });
    await recordBillingEvent(tx, invoice, {
      type: 'PAYMENT_CONFIRMED',
      actorId: payment.confirmedById,
      invoiceId,
      metadata: {
        from: invoice.status,
        amountCents: invoice.amountCents,
        paidOn: payment.paidOn,
        paymentMethod: payment.paymentMethod,
      },
    });
    return updated;
  });
}

/** "Marcar como paga" no Super Admin. */
export async function markInvoicePaid(invoiceId: string, input: unknown, now = new Date()) {
  const session = await requireSuperAdmin();
  const { paidOn, paymentMethod } = parseBillingInput(confirmInvoiceSchema, input);
  if (paidOn > billingToday(now)) {
    throw new ValidationError('A data do pagamento não pode ser no futuro.');
  }
  return confirmInvoicePayment(
    invoiceId,
    { paidOn, paymentMethod, confirmedById: session.userId },
    now,
  );
}

/** "Já paguei": só o dono, só fatura do próprio estabelecimento. Nunca confirma. */
export async function reportInvoicePayment(invoiceId: string, now = new Date()) {
  const session = await requireTenantRole('OWNER');
  return changeInvoice(invoiceId, session.tenantId, async (tx, invoice) => {
    if (invoice.status === 'IN_REVIEW' || invoice.status === 'PAID') return invoice;
    if (invoice.status === 'CANCELLED') {
      throw new BusinessRuleError('Esta fatura foi cancelada. Não é preciso pagar.');
    }
    const updated = await tx.storeInvoice.update({
      where: { id: invoiceId },
      data: {
        status: 'IN_REVIEW',
        reportedAt: now,
        reportedById: session.userId,
        version: { increment: 1 },
      },
    });
    await recordBillingEvent(tx, invoice, {
      type: 'PAYMENT_REPORTED',
      actorId: session.userId,
      invoiceId,
    });
    return updated;
  });
}

/** "Não encontrei o pagamento": volta para pendente com pelo menos 2 dias inteiros. */
export async function rejectReportedPayment(invoiceId: string, now = new Date()) {
  const session = await requireSuperAdmin();
  return changeInvoice(invoiceId, null, async (tx, invoice) => {
    if (invoice.status !== 'IN_REVIEW') {
      throw new BusinessRuleError('Esta fatura não está mais em conferência. Atualize a página.');
    }
    const extendedUntil = extensionAfterRejection(
      billingToday(now),
      toBillingDay(invoice.extendedUntil),
    );
    const updated = await tx.storeInvoice.update({
      where: { id: invoiceId },
      data: {
        status: 'PENDING',
        reportedAt: null,
        reportedById: null,
        extendedUntil: billingDayToDate(extendedUntil),
        version: { increment: 1 },
      },
    });
    await recordBillingEvent(tx, invoice, {
      type: 'PAYMENT_NOT_FOUND',
      actorId: session.userId,
      invoiceId,
      metadata: { extendedUntil },
    });
    return updated;
  });
}

/** "Dar prazo": a loja não é pausada por esta fatura até o fim do dia escolhido. */
export async function extendInvoice(invoiceId: string, input: unknown, now = new Date()) {
  const session = await requireSuperAdmin();
  const { until } = parseBillingInput(extendInvoiceSchema, input);
  return changeInvoice(invoiceId, null, async (tx, invoice) => {
    if (invoice.status !== 'PENDING') {
      throw new BusinessRuleError('Só dá para dar prazo a uma fatura pendente.');
    }
    const pausesOn = storePausesOn(
      [
        {
          status: 'PENDING',
          dueOn: dateToBillingDay(invoice.dueOn),
          extendedUntil: toBillingDay(invoice.extendedUntil),
        },
      ],
      await getBillingSettings(tx),
    );
    if (until < billingToday(now) || (pausesOn && until < pausesOn)) {
      throw new ValidationError('Escolha um dia depois do prazo que a loja já tem.');
    }
    const updated = await tx.storeInvoice.update({
      where: { id: invoiceId },
      data: { extendedUntil: billingDayToDate(until), version: { increment: 1 } },
    });
    await recordBillingEvent(tx, invoice, {
      type: 'INVOICE_EXTENDED',
      actorId: session.userId,
      invoiceId,
      metadata: { from: toBillingDay(invoice.extendedUntil), until },
    });
    return updated;
  });
}

export async function cancelInvoice(invoiceId: string, input: unknown, now = new Date()) {
  const session = await requireSuperAdmin();
  const { reason } = parseBillingInput(invoiceReasonSchema, input);
  return changeInvoice(invoiceId, null, async (tx, invoice) => {
    if (invoice.status === 'CANCELLED') return invoice;
    if (invoice.status === 'PAID') {
      throw new BusinessRuleError('Desfaça o pagamento antes de cancelar esta fatura.');
    }
    const updated = await tx.storeInvoice.update({
      where: { id: invoiceId },
      data: { status: 'CANCELLED', cancelledAt: now, version: { increment: 1 } },
    });
    await recordBillingEvent(tx, invoice, {
      type: 'INVOICE_CANCELLED',
      actorId: session.userId,
      invoiceId,
      metadata: { from: invoice.status, reason },
    });
    return updated;
  });
}

/**
 * Desfaz um "Marcar como paga" feito por engano. A fatura volta ao que era; se
 * já estava atrasada, a loja ganha 2 dias em vez de parar na hora.
 */
export async function undoInvoicePayment(invoiceId: string, input: unknown, now = new Date()) {
  const session = await requireSuperAdmin();
  const { reason } = parseBillingInput(invoiceReasonSchema, input);
  return changeInvoice(invoiceId, null, async (tx, invoice) => {
    if (invoice.status !== 'PAID') {
      throw new BusinessRuleError('Esta fatura não está marcada como paga.');
    }
    if (invoice.externalPaymentId) {
      throw new BusinessRuleError('Pagamento automático não pode ser desfeito por aqui.');
    }
    const status = invoice.reportedAt ? 'IN_REVIEW' : 'PENDING';
    const updated = await tx.storeInvoice.update({
      where: { id: invoiceId },
      data: {
        status,
        paidOn: null,
        paymentMethod: null,
        confirmedAt: null,
        confirmedById: null,
        extendedUntil: billingDayToDate(
          extensionAfterRejection(billingToday(now), toBillingDay(invoice.extendedUntil)),
        ),
        version: { increment: 1 },
      },
    });
    await recordBillingEvent(tx, invoice, {
      type: 'PAYMENT_UNDONE',
      actorId: session.userId,
      invoiceId,
      metadata: { to: status, reason, paidOn: toBillingDay(invoice.paidOn) },
    });
    return updated;
  });
}

export async function createExtraInvoice(scope: StoreScope, input: unknown, now = new Date()) {
  const session = await requireSuperAdmin();
  const { amountCents, dueOn, description } = parseBillingInput(extraInvoiceSchema, input);
  const today = billingToday(now);
  if (dueOn < today || dueOn > addBillingDays(today, 365)) {
    throw new ValidationError('O vencimento deve ser de hoje até um ano à frente.');
  }
  const created = await changeStoreBilling(scope, async (tx): Promise<InvoiceChange> => {
    const { pixKey, pixRecipientName } = await getBillingSettings(tx);
    if (!pixKey || !pixRecipientName) {
      throw new BusinessRuleError('Cadastre a chave Pix e o recebedor antes de criar faturas.');
    }
    const invoice = await tx.storeInvoice.create({
      data: {
        tenantId: scope.tenantId,
        storeId: scope.storeId,
        kind: 'EXTRA',
        amountCents,
        dueOn: billingDayToDate(dueOn),
        description,
      },
    });
    await recordBillingEvent(tx, scope, {
      type: 'INVOICE_CREATED',
      actorId: session.userId,
      invoiceId: invoice.id,
      metadata: { kind: 'EXTRA', amountCents, dueOn },
    });
    return {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      invoiceId: invoice.id,
      status: invoice.status,
    };
  });
  await notifyAfterCommit((db) =>
    syncBillingNotifications(db, { tenantId: scope.tenantId, storeId: scope.storeId }),
  );
  return created;
}
