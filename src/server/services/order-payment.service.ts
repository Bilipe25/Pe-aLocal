import 'server-only';
import { lockStore, program } from './courier-ledger';

import type {
  AuditAction,
  OrderChangeSource,
  OrderModality,
  OrderStatus,
  PaymentMethodType,
  PaymentProvider,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

import {
  assertPaymentTransition,
  getPaymentTransitionTarget,
  type PaymentOperation,
} from '@/domain/orders/payment-workflow';
import { activeReceiptMethods, RECEIPT_METHOD_LABEL } from '@/domain/orders/receipt-methods';
import type {
  ConfirmPaymentInput,
  MarkPaymentFailedInput,
  OrderVersionInput,
  RefundPaymentInput,
} from '@/features/orders/schemas';
import { getDb } from '@/server/database/client';
import {
  AuthorizationError,
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  OrderPaymentConsistencyError,
} from '@/server/errors';
import * as orderAudit from './order-audit.service';
import type { OrderMutationContext, OrderMutationResult } from './order-mutation.types';
import { appendOrderOutboxEvent } from './order-outbox.service';
import { appendPaymentStatusHistory } from './order-payment-history.service';

const ORDER_CONFLICT_MESSAGE =
  'Este pedido foi alterado por outra pessoa. Atualize a central antes de continuar.';

interface PaymentOrderSnapshot {
  id: string;
  tenantId: string;
  storeId: string;
  orderNumber: number;
  total: number;
  status: OrderStatus;
  modality: OrderModality;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethodType;
  version: number;
  payment: {
    id: string;
    status: PaymentStatus;
    method: PaymentMethodType;
    amount: number;
    provider: PaymentProvider | null;
  } | null;
}

interface PaymentActor {
  tenantId: string;
  storeId: string;
  userId: string | null;
  userName: string;
  source: OrderChangeSource;
}

interface TransitionOptions {
  operation: PaymentOperation;
  expectedVersion: number;
  actor: PaymentActor;
  reasonCode?: string;
  note?: string;
  refundMethod?: PaymentMethodType;
  /** Forma recebida, quando foi outra que não a combinada. */
  receiptMethod?: PaymentMethodType;
}

function conflict(): never {
  throw new ConflictError(ORDER_CONFLICT_MESSAGE);
}

/**
 * Confere a forma recebida e devolve só quando ela muda. Pedido pago ou
 * cancelado não troca, e a forma nova precisa estar ativa na loja.
 */
export async function resolveReceiptMethod(
  tx: Prisma.TransactionClient,
  order: Pick<PaymentOrderSnapshot, 'storeId' | 'modality' | 'status' | 'paymentStatus'> & {
    paymentMethod: PaymentMethodType;
    payment: { provider: PaymentProvider | null } | null;
  },
  method: PaymentMethodType | undefined,
): Promise<PaymentMethodType | undefined> {
  if (!method || method === order.paymentMethod) return undefined;
  if (
    order.status === 'CANCELLED' ||
    !['PENDING', 'CUSTOMER_REPORTED_PAID'].includes(order.paymentStatus)
  ) {
    throw new BusinessRuleError(
      'Este pedido já foi pago ou cancelado. A forma de pagamento não pode mais mudar.',
    );
  }
  if (order.payment?.provider) {
    throw new BusinessRuleError(
      'Pagamentos online são confirmados e reconciliados automaticamente.',
    );
  }
  const settings = await tx.storeSettings.findUnique({
    where: { storeId: order.storeId },
    select: {
      acceptsPix: true,
      acceptsCash: true,
      acceptsCardInPerson: true,
      acceptsCardOnDelivery: true,
      pixKeyType: true,
      pixKey: true,
    },
  });
  if (!activeReceiptMethods(settings, order.modality).includes(method)) {
    throw new BusinessRuleError(
      'Esta forma de pagamento não está ativa na loja. Atualize a tela e escolha outra.',
    );
  }
  return method;
}

/** Fica no histórico do pedido: "Combinado em Pix, recebido em Dinheiro". */
export function receiptChangeNote(from: PaymentMethodType, to: PaymentMethodType) {
  return `Combinado: ${RECEIPT_METHOD_LABEL[from]}. Recebido: ${RECEIPT_METHOD_LABEL[to]}.`;
}

function assertPaymentConsistency(order: PaymentOrderSnapshot): void {
  if (
    !order.payment ||
    order.payment.status !== order.paymentStatus ||
    order.payment.method !== order.paymentMethod ||
    order.payment.amount !== order.total
  ) {
    throw new OrderPaymentConsistencyError();
  }
}

function auditAction(operation: PaymentOperation): AuditAction {
  switch (operation) {
    case 'REPORT_BY_CUSTOMER':
      return 'PAYMENT_REPORTED';
    case 'CONFIRM_MANUALLY':
    case 'CONFIRM_ON_COMPLETION':
      return 'PAYMENT_CONFIRMED';
    case 'MARK_FAILED':
      return 'PAYMENT_FAILED';
    case 'CANCEL':
      return 'PAYMENT_CANCELLED';
    case 'REFUND':
      return 'PAYMENT_REFUNDED';
    case 'RETRY_FAILED':
      return 'UPDATE';
  }
}

function paymentMutationData(
  order: PaymentOrderSnapshot,
  options: TransitionOptions,
  changedAt: Date,
): Prisma.PaymentUpdateManyMutationInput {
  const status = getPaymentTransitionTarget(options.operation);
  const common = { status };

  switch (options.operation) {
    case 'REPORT_BY_CUSTOMER':
      return { ...common, reportedAt: changedAt };
    case 'CONFIRM_MANUALLY':
    case 'CONFIRM_ON_COMPLETION':
      return {
        ...common,
        paidAt: changedAt,
        confirmedBy: options.actor.userId,
        failedAt: null,
        failureReasonCode: null,
        failureNote: null,
      };
    case 'MARK_FAILED':
      return {
        ...common,
        failedAt: changedAt,
        failureReasonCode: options.reasonCode,
        failureNote: options.note,
      };
    case 'RETRY_FAILED':
      return {
        ...common,
        failedAt: null,
        failureReasonCode: null,
        failureNote: null,
      };
    case 'CANCEL':
      return { ...common, cancelledAt: changedAt };
    case 'REFUND':
      return {
        ...common,
        refundedAt: changedAt,
        refundedBy: options.actor.userId,
        refundReasonCode: options.reasonCode,
        refundNote: options.note,
        refundAmount: order.payment!.amount,
        refundMethod: options.refundMethod,
      };
  }
}

async function transitionPayment(
  tx: Prisma.TransactionClient,
  order: PaymentOrderSnapshot,
  options: TransitionOptions,
): Promise<OrderMutationResult> {
  if (order.version !== options.expectedVersion) conflict();
  assertPaymentConsistency(order);
  if (order.payment?.provider) {
    throw new BusinessRuleError(
      'Pagamentos online são confirmados e reconciliados automaticamente.',
    );
  }
  assertPaymentTransition(
    {
      status: order.paymentStatus,
      method: options.receiptMethod ?? order.paymentMethod,
      orderStatus: order.status,
      modality: order.modality,
    },
    options.operation,
  );

  const { receiptMethod } = options;
  const nextStatus = getPaymentTransitionTarget(options.operation);
  const nextVersion = options.expectedVersion + 1;
  const changedAt = new Date();
  const updated = await tx.order.updateMany({
    where: {
      id: order.id,
      tenantId: options.actor.tenantId,
      storeId: options.actor.storeId,
      status: order.status,
      paymentStatus: order.paymentStatus,
      version: options.expectedVersion,
    },
    data: {
      paymentStatus: nextStatus,
      version: { increment: 1 },
      // Pedido e pagamento trocam de forma juntos: o banco recusa os dois diferentes.
      ...(receiptMethod ? { paymentMethod: receiptMethod, changeFor: null } : {}),
    },
  });
  if (updated.count !== 1) conflict();

  // Antecipar o histórico permite ao trigger de compatibilidade distinguir o
  // writer novo de uma transição feita por uma versão anterior do Worker.
  await appendPaymentStatusHistory(tx, {
    tenantId: options.actor.tenantId,
    storeId: options.actor.storeId,
    orderId: order.id,
    paymentId: order.payment!.id,
    fromStatus: order.paymentStatus,
    toStatus: nextStatus,
    changedById: options.actor.userId,
    actorNameSnapshot: options.actor.userName,
    source: options.actor.source,
    reasonCode: options.reasonCode,
    note: receiptMethod ? receiptChangeNote(order.paymentMethod, receiptMethod) : options.note,
    orderVersionFrom: options.expectedVersion,
    orderVersionTo: nextVersion,
    createdAt: changedAt,
  });

  const paymentUpdated = await tx.payment.updateMany({
    where: {
      id: order.payment!.id,
      orderId: order.id,
      method: order.paymentMethod,
      status: order.paymentStatus,
      amount: order.total,
    },
    data: {
      ...paymentMutationData(order, options, changedAt),
      ...(receiptMethod ? { method: receiptMethod } : {}),
    },
  });
  if (paymentUpdated.count !== 1) conflict();

  // Pedido de mesa servido antes de pagar: o uso da oferta só é contado agora.
  if (order.status === 'DELIVERED' && nextStatus === 'PAID') {
    await tx.storeOfferUsage.updateMany({
      where: { orderId: order.id, status: 'RESERVED' },
      data: { status: 'CONSUMED', consumedAt: changedAt, expiresAt: null },
    });
  }

  const paymentAuditId = await orderAudit.writePaymentAudit(tx, options.actor, {
    orderId: order.id,
    paymentId: order.payment!.id,
    action: auditAction(options.operation),
    previousStatus: order.paymentStatus,
    nextStatus,
    previousVersion: options.expectedVersion,
    nextVersion,
    source: options.actor.source,
    reasonCode: options.reasonCode,
    hasNote: options.note !== undefined,
    ...(receiptMethod ? { methodChange: { from: order.paymentMethod, to: receiptMethod } } : {}),
  });
  const outboxEvent = await appendOrderOutboxEvent(tx, {
    tenantId: options.actor.tenantId,
    storeId: options.actor.storeId,
    orderId: order.id,
    auditLogId: paymentAuditId,
    eventType: 'PAYMENT_UPDATED',
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: nextStatus,
    aggregateVersion: nextVersion,
    occurredAt: changedAt,
  });

  return {
    orderId: order.id,
    storeId: order.storeId,
    status: order.status,
    paymentStatus: nextStatus,
    version: nextVersion,
    paymentUpdated: true,
    outboxEventIds: [outboxEvent.id],
  };
}

async function getScopedOrder(
  tx: Prisma.TransactionClient,
  context: OrderMutationContext,
  orderId: string,
): Promise<PaymentOrderSnapshot> {
  const order = await tx.order.findFirst({
    where: { id: orderId, tenantId: context.tenantId, storeId: context.storeId },
    select: {
      id: true,
      tenantId: true,
      storeId: true,
      orderNumber: true,
      total: true,
      status: true,
      modality: true,
      paymentStatus: true,
      paymentMethod: true,
      version: true,
      payment: {
        select: { id: true, status: true, method: true, amount: true, provider: true },
      },
    },
  });
  if (!order) throw new NotFoundError('Pedido');
  return order;
}

function dashboardActor(context: OrderMutationContext): PaymentActor {
  return {
    tenantId: context.tenantId,
    storeId: context.storeId,
    userId: context.userId,
    userName: context.userName,
    source: 'DASHBOARD',
  };
}

export async function confirmManualPayment(
  context: OrderMutationContext,
  input: ConfirmPaymentInput,
): Promise<OrderMutationResult> {
  if (!context.canConfirmPayment) {
    throw new AuthorizationError('Seu perfil não possui permissão para confirmar pagamentos.');
  }
  return getDb().$transaction(async (tx) => {
    const splitBill = await tx.diningSessionPayment.findFirst({
      where: {
        tenantId: context.tenantId,
        storeId: context.storeId,
        status: { in: ['PENDING', 'CONFIRMED'] },
        diningTableSession: { status: 'OPEN', orders: { some: { id: input.orderId } } },
      },
      select: { id: true },
    });
    if (splitBill) {
      throw new BusinessRuleError(
        'A conta desta mesa está sendo paga por pessoa. Termine de receber no Salão.',
      );
    }
    return confirmManualPaymentInTransaction(tx, context, input);
  });
}

export async function confirmManualPaymentInTransaction(
  tx: Prisma.TransactionClient,
  context: OrderMutationContext,
  input: ConfirmPaymentInput,
): Promise<OrderMutationResult> {
  if (!context.canConfirmPayment) {
    throw new AuthorizationError('Seu perfil não possui permissão para confirmar pagamentos.');
  }
  const order = await getScopedOrder(tx, context, input.orderId);
  if (order.version !== input.expectedVersion) conflict();
  const receiptMethod = await resolveReceiptMethod(tx, order, input.method);
  if (
    order.modality === 'DELIVERY' &&
    order.status === 'OUT_FOR_DELIVERY' &&
    !context.pendingId &&
    (await program(tx, context))
  ) {
    await lockStore(tx, context);
    const stop = await tx.courierStop.findUnique({ where: { orderId: order.id } });
    if (stop?.pendingId) throw new BusinessRuleError('Aguarde a confirmação da entrega.');
    if (stop && (receiptMethod ?? order.paymentMethod) === 'CASH')
      throw new BusinessRuleError('Conclua a entrega para indicar com quem ficou o dinheiro.');
  }
  if (order.status === 'CANCELLED') {
    throw new BusinessRuleError('Um pedido cancelado não pode ser marcado como pago.');
  }
  return transitionPayment(tx, order, {
    operation: 'CONFIRM_MANUALLY',
    expectedVersion: input.expectedVersion,
    actor: dashboardActor(context),
    receiptMethod,
  });
}

export async function markPaymentFailed(
  context: OrderMutationContext,
  input: MarkPaymentFailedInput,
): Promise<OrderMutationResult> {
  if (!context.canConfirmPayment) {
    throw new AuthorizationError('Seu perfil não possui permissão para revisar pagamentos.');
  }
  return getDb().$transaction(async (tx) =>
    transitionPayment(tx, await getScopedOrder(tx, context, input.orderId), {
      operation: 'MARK_FAILED',
      expectedVersion: input.expectedVersion,
      actor: dashboardActor(context),
      reasonCode: input.reasonCode,
      note: input.note,
    }),
  );
}

export async function retryFailedPayment(
  context: OrderMutationContext,
  input: OrderVersionInput,
): Promise<OrderMutationResult> {
  if (!context.canConfirmPayment) {
    throw new AuthorizationError('Seu perfil não possui permissão para revisar pagamentos.');
  }
  return getDb().$transaction(async (tx) =>
    transitionPayment(tx, await getScopedOrder(tx, context, input.orderId), {
      operation: 'RETRY_FAILED',
      expectedVersion: input.expectedVersion,
      actor: dashboardActor(context),
    }),
  );
}

export async function refundPayment(
  context: OrderMutationContext,
  input: RefundPaymentInput,
): Promise<OrderMutationResult> {
  if (!context.canRefundPayment) {
    throw new AuthorizationError('Seu perfil não possui permissão para registrar reembolsos.');
  }
  return getDb().$transaction(async (tx) =>
    transitionPayment(tx, await getScopedOrder(tx, context, input.orderId), {
      operation: 'REFUND',
      expectedVersion: input.expectedVersion,
      actor: dashboardActor(context),
      reasonCode: input.reasonCode,
      note: input.note,
      refundMethod: input.refundMethod,
    }),
  );
}

export async function reportCustomerPixPayment(reportToken: string): Promise<OrderMutationResult> {
  try {
    return await getDb().$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { paymentReportToken: reportToken },
        select: {
          id: true,
          tenantId: true,
          storeId: true,
          orderNumber: true,
          total: true,
          status: true,
          modality: true,
          paymentStatus: true,
          paymentMethod: true,
          version: true,
          paymentReportExpiresAt: true,
          payment: {
            select: { id: true, status: true, method: true, amount: true, provider: true },
          },
        },
      });
      if (!order) throw new NotFoundError('Pedido');
      assertPaymentConsistency(order);
      if (order.paymentMethod !== 'PIX') {
        throw new BusinessRuleError('Somente pagamentos Pix podem ser informados pelo cliente.');
      }
      if (order.paymentStatus === 'CUSTOMER_REPORTED_PAID' || order.paymentStatus === 'PAID') {
        return {
          orderId: order.id,
          storeId: order.storeId,
          status: order.status,
          paymentStatus: order.paymentStatus,
          version: order.version,
          paymentUpdated: false,
          outboxEventIds: [],
        };
      }
      if (!order.paymentReportExpiresAt || order.paymentReportExpiresAt <= new Date()) {
        throw new BusinessRuleError('O prazo para informar este pagamento expirou.');
      }

      return transitionPayment(tx, order, {
        operation: 'REPORT_BY_CUSTOMER',
        expectedVersion: order.version,
        actor: {
          tenantId: order.tenantId,
          storeId: order.storeId,
          userId: null,
          userName: 'Cliente',
          source: 'CUSTOMER',
        },
      });
    });
  } catch (error) {
    if (!(error instanceof ConflictError)) throw error;
    const order = await getDb().order.findUnique({
      where: { paymentReportToken: reportToken },
      select: {
        id: true,
        storeId: true,
        status: true,
        paymentStatus: true,
        version: true,
      },
    });
    if (
      order &&
      (order.paymentStatus === 'CUSTOMER_REPORTED_PAID' || order.paymentStatus === 'PAID')
    ) {
      return {
        orderId: order.id,
        storeId: order.storeId,
        status: order.status,
        paymentStatus: order.paymentStatus,
        version: order.version,
        paymentUpdated: false,
        outboxEventIds: [],
      };
    }
    throw error;
  }
}
