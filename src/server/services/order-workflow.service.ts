import 'server-only';

import type {
  AuditAction,
  OrderCancellationReasonCode,
  OrderModality,
  OrderOutboxEventType,
  OrderStatus,
  PaymentMethodType,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

import { assertOrderTransition } from '@/domain/orders/order-workflow';
import { assertPaymentTransition } from '@/domain/orders/payment-workflow';
import type {
  CancelOrderInput,
  CompleteOrderInput,
  DispatchOrderInput,
  OrderVersionInput,
} from '@/features/orders/schemas';
import { getDb } from '@/server/database/client';
import {
  AuthorizationError,
  BusinessRuleError,
  ConcurrencyError,
  ConflictError,
  NotFoundError,
  OrderPaymentConsistencyError,
  OrderUndoNotAllowedError,
} from '@/server/errors';
import {
  activeMember as requireActiveCourier,
  assignStop,
  recordDelivery,
  lockStore,
  program,
} from './courier-ledger';
import * as orderAudit from './order-audit.service';
import { appendOrderOutboxEvent } from './order-outbox.service';
import { appendPaymentStatusHistory } from './order-payment-history.service';
import {
  confirmManualPaymentInTransaction,
  receiptChangeNote,
  resolveReceiptMethod,
} from './order-payment.service';
import type { OrderMutationContext, OrderStatusMutationResult } from './order-mutation.types';

export type {
  OrderMutationContext,
  OrderMutationResult,
  OrderStatusMutationResult,
} from './order-mutation.types';

const ORDER_CONFLICT_MESSAGE =
  'Este pedido foi alterado por outra pessoa. Atualize a central antes de continuar.';
const UNDO_WINDOW_MS = 2 * 60 * 1000;

interface OrderSnapshot {
  id: string;
  storeId: string;
  orderNumber: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethodType;
  modality: OrderModality;
  version: number;
  total: number;
  courierId: string | null;
  payment: {
    id: string;
    status: PaymentStatus;
    method: PaymentMethodType;
    amount: number;
    provider: 'MERCADO_PAGO' | null;
  } | null;
  couponReservation: {
    id: string;
    status: 'ACTIVE' | 'CONSUMED' | 'RELEASED' | 'EXPIRED';
  } | null;
}

function conflict(): never {
  throw new ConflictError(ORDER_CONFLICT_MESSAGE);
}

function affectedCourier(context: OrderMutationContext, courierId: string | null) {
  return courierId ? { tenantId: context.tenantId, userId: courierId } : undefined;
}

function assertExpectedVersion(order: OrderSnapshot, expectedVersion: number): void {
  if (order.version !== expectedVersion) conflict();
}

function assertPaymentConsistency(order: OrderSnapshot): void {
  if (
    !order.payment ||
    order.payment.status !== order.paymentStatus ||
    order.payment.method !== order.paymentMethod ||
    order.payment.amount !== order.total
  ) {
    throw new OrderPaymentConsistencyError();
  }
}

async function getOrderSnapshot(
  tx: Prisma.TransactionClient,
  context: OrderMutationContext,
  orderId: string,
): Promise<OrderSnapshot> {
  const order = await tx.order.findFirst({
    where: {
      id: orderId,
      tenantId: context.tenantId,
      storeId: context.storeId,
      ...(context.onlyCourierId ? { courierId: context.onlyCourierId } : {}),
    },
    select: {
      id: true,
      storeId: true,
      orderNumber: true,
      status: true,
      paymentStatus: true,
      paymentMethod: true,
      modality: true,
      version: true,
      total: true,
      courierId: true,
      payment: {
        select: {
          id: true,
          status: true,
          method: true,
          amount: true,
          provider: true,
        },
      },
      couponReservation: {
        select: {
          id: true,
          status: true,
        },
      },
    },
  });

  if (!order) throw new NotFoundError('Pedido');
  assertPaymentConsistency(order);
  return order;
}

function statusTimestampData(
  status: OrderStatus,
  changedAt: Date,
): Prisma.OrderUpdateManyMutationInput {
  switch (status) {
    case 'CONFIRMED':
      return { acceptedAt: changedAt };
    case 'PREPARING':
      return { preparingAt: changedAt };
    case 'READY':
      return { readyAt: changedAt };
    case 'OUT_FOR_DELIVERY':
      return { dispatchedAt: changedAt };
    case 'DELIVERED':
      return { deliveredAt: changedAt };
    case 'PENDING':
    case 'AWAITING_PAYMENT':
    case 'CANCELLED':
      return {};
  }
}

async function createStatusHistory(
  tx: Prisma.TransactionClient,
  context: OrderMutationContext,
  data: {
    orderId: string;
    fromStatus: OrderStatus;
    toStatus: OrderStatus;
    note?: string;
    reasonCode?: OrderCancellationReasonCode;
    versionFrom: number;
    versionTo: number;
    isUndo?: boolean;
    revertsHistoryId?: string;
  },
): Promise<void> {
  await tx.orderStatusHistory.create({
    data: {
      orderId: data.orderId,
      fromStatus: data.fromStatus,
      toStatus: data.toStatus,
      note: data.note,
      reasonCode: data.reasonCode,
      versionFrom: data.versionFrom,
      versionTo: data.versionTo,
      changedBy: context.userId,
      changedById: context.userId,
      actorNameSnapshot: context.userName,
      source: 'DASHBOARD',
      isUndo: data.isUndo ?? false,
      revertsHistoryId: data.revertsHistoryId,
    },
  });
}

function auditActionForStatus(status: OrderStatus): AuditAction {
  switch (status) {
    case 'CONFIRMED':
      return 'ORDER_ACCEPTED';
    case 'PREPARING':
      return 'ORDER_PREPARATION_STARTED';
    case 'READY':
      return 'ORDER_READY';
    case 'OUT_FOR_DELIVERY':
      return 'ORDER_DISPATCHED';
    case 'DELIVERED':
      return 'ORDER_COMPLETED';
    case 'CANCELLED':
      return 'ORDER_CANCELLED';
    case 'PENDING':
    case 'AWAITING_PAYMENT':
      return 'STATUS_CHANGE';
  }
}

function outboxEventTypeForStatus(status: OrderStatus): OrderOutboxEventType {
  switch (status) {
    case 'CONFIRMED':
      return 'ORDER_ACCEPTED';
    case 'PREPARING':
      return 'ORDER_PREPARING';
    case 'READY':
      return 'ORDER_READY';
    case 'OUT_FOR_DELIVERY':
      return 'ORDER_DISPATCHED';
    case 'DELIVERED':
      return 'ORDER_COMPLETED';
    case 'CANCELLED':
      return 'ORDER_CANCELLED';
    case 'PENDING':
    case 'AWAITING_PAYMENT':
      throw new BusinessRuleError('A transição não possui evento operacional direto.');
  }
}

export async function transitionOrderInTransaction(
  tx: Prisma.TransactionClient,
  context: OrderMutationContext,
  input: OrderVersionInput,
  targetStatus: OrderStatus,
  courierId: string | null = null,
): Promise<OrderStatusMutationResult> {
  const agreed = await getOrderSnapshot(tx, context, input.orderId);
  assertExpectedVersion(agreed, input.expectedVersion);
  // Daqui em diante vale a forma recebida; `agreed` guarda a que estava combinada.
  const { receiptMethod } = context;
  const order = receiptMethod ? { ...agreed, paymentMethod: receiptMethod } : agreed;
  assertOrderTransition(order, targetStatus);
  const courier = courierId ? await requireActiveCourier(tx, context.tenantId, courierId) : null;

  if (order.modality === 'DELIVERY') {
    if (targetStatus === 'OUT_FOR_DELIVERY' && courier)
      await assignStop(tx, context, order.id, courier.id);
    if (targetStatus === 'DELIVERED')
      await recordDelivery(
        tx,
        receiptMethod ? { ...context, originalMethod: agreed.paymentMethod } : context,
        order,
      );
  }
  const changedAt = new Date();
  const confirmPaymentOnCompletion =
    targetStatus === 'DELIVERED' &&
    order.modality !== 'DINE_IN' &&
    order.paymentMethod !== 'PIX' &&
    order.paymentStatus === 'PENDING';
  if (confirmPaymentOnCompletion && !context.canConfirmPayment) {
    throw new AuthorizationError(
      'Seu perfil não possui permissão para confirmar o pagamento na conclusão.',
    );
  }
  if (confirmPaymentOnCompletion) {
    assertPaymentTransition(
      {
        status: order.paymentStatus,
        method: order.paymentMethod,
        orderStatus: order.status,
      },
      'CONFIRM_ON_COMPLETION',
    );
  }
  const nextPaymentStatus = confirmPaymentOnCompletion ? 'PAID' : order.paymentStatus;

  const updated = await tx.order.updateMany({
    where: {
      id: order.id,
      tenantId: context.tenantId,
      storeId: context.storeId,
      status: order.status,
      paymentStatus: order.paymentStatus,
      version: input.expectedVersion,
      ...(context.onlyCourierId ? { courierId: context.onlyCourierId } : {}),
    },
    data: {
      status: targetStatus,
      paymentStatus: nextPaymentStatus,
      statusChangedAt: changedAt,
      version: { increment: 1 },
      ...statusTimestampData(targetStatus, changedAt),
      ...(courier ? { courierId: courier.id } : {}),
      ...(receiptMethod ? { paymentMethod: receiptMethod, changeFor: null } : {}),
    },
  });
  if (updated.count !== 1) conflict();

  if (confirmPaymentOnCompletion) {
    await appendPaymentStatusHistory(tx, {
      tenantId: context.tenantId,
      storeId: context.storeId,
      orderId: order.id,
      paymentId: order.payment!.id,
      fromStatus: order.paymentStatus,
      toStatus: 'PAID',
      changedById: context.userId,
      actorNameSnapshot: context.userName,
      source: 'DASHBOARD',
      reasonCode: 'ORDER_COMPLETED',
      note: receiptMethod ? receiptChangeNote(agreed.paymentMethod, receiptMethod) : undefined,
      orderVersionFrom: input.expectedVersion,
      orderVersionTo: input.expectedVersion + 1,
      createdAt: changedAt,
    });
    const paymentUpdated = await tx.payment.updateMany({
      where: {
        orderId: order.id,
        method: agreed.paymentMethod,
        status: order.paymentStatus,
      },
      data: {
        ...(receiptMethod ? { method: receiptMethod } : {}),
        status: 'PAID',
        paidAt: changedAt,
        confirmedBy: context.userId,
      },
    });
    if (paymentUpdated.count !== 1) conflict();
  }

  if (targetStatus === 'DELIVERED' && nextPaymentStatus === 'PAID') {
    await tx.storeOfferUsage.updateMany({
      where: { orderId: order.id, status: 'RESERVED' },
      data: { status: 'CONSUMED', consumedAt: changedAt, expiresAt: null },
    });
  }

  await createStatusHistory(tx, context, {
    orderId: order.id,
    fromStatus: order.status,
    toStatus: targetStatus,
    note: confirmPaymentOnCompletion
      ? 'Pagamento confirmado durante a conclusão do pedido'
      : courier
        ? `Entregador: ${courier.name}`
        : undefined,
    versionFrom: input.expectedVersion,
    versionTo: input.expectedVersion + 1,
  });

  const statusAuditId = await orderAudit.writeOrderStatusAudit(tx, context, {
    orderId: order.id,
    action: auditActionForStatus(targetStatus),
    previousStatus: order.status,
    nextStatus: targetStatus,
    previousVersion: input.expectedVersion,
    nextVersion: input.expectedVersion + 1,
  });
  const orderEvent = await appendOrderOutboxEvent(tx, {
    tenantId: context.tenantId,
    storeId: context.storeId,
    orderId: order.id,
    auditLogId: statusAuditId,
    eventType: outboxEventTypeForStatus(targetStatus),
    orderNumber: order.orderNumber,
    status: targetStatus,
    paymentStatus: nextPaymentStatus,
    aggregateVersion: input.expectedVersion + 1,
    occurredAt: changedAt,
  });
  const outboxEventIds = [orderEvent.id];

  if (confirmPaymentOnCompletion) {
    const paymentAuditId = await orderAudit.writePaymentAudit(tx, context, {
      orderId: order.id,
      paymentId: order.payment!.id,
      action: 'PAYMENT_CONFIRMED',
      previousStatus: order.paymentStatus,
      nextStatus: 'PAID',
      previousVersion: input.expectedVersion,
      nextVersion: input.expectedVersion + 1,
      ...(receiptMethod ? { methodChange: { from: agreed.paymentMethod, to: receiptMethod } } : {}),
    });
    const paymentEvent = await appendOrderOutboxEvent(tx, {
      tenantId: context.tenantId,
      storeId: context.storeId,
      orderId: order.id,
      auditLogId: paymentAuditId,
      eventType: 'PAYMENT_UPDATED',
      orderNumber: order.orderNumber,
      status: targetStatus,
      paymentStatus: 'PAID',
      aggregateVersion: input.expectedVersion + 1,
      occurredAt: changedAt,
    });
    outboxEventIds.push(paymentEvent.id);
  }

  return {
    orderId: order.id,
    storeId: order.storeId,
    status: targetStatus,
    paymentStatus: nextPaymentStatus,
    version: input.expectedVersion + 1,
    statusChangedAt: changedAt,
    paymentUpdated: confirmPaymentOnCompletion,
    outboxEventIds,
    courier: affectedCourier(context, courier?.id ?? order.courierId),
  };
}

async function transitionOrder(
  context: OrderMutationContext,
  input: OrderVersionInput,
  targetStatus: OrderStatus,
  courierId?: string | null,
): Promise<OrderStatusMutationResult> {
  return getDb().$transaction((tx) =>
    transitionOrderInTransaction(tx, context, input, targetStatus, courierId),
  );
}

export async function acceptOrderInTransaction(
  tx: Prisma.TransactionClient,
  context: OrderMutationContext,
  input: OrderVersionInput,
): Promise<OrderStatusMutationResult> {
  if (context.expectedDiningSessionId) {
    // Mesa trocada ou fechada enquanto o pedido era gravado: desfaz tudo.
    const inSession = await tx.order.count({
      where: { id: input.orderId, diningTableSessionId: context.expectedDiningSessionId },
    });
    if (inSession !== 1) throw new ConcurrencyError('O atendimento da mesa');
  }
  return transitionOrderInTransaction(tx, context, input, 'CONFIRMED');
}

export function acceptOrder(
  context: OrderMutationContext,
  input: OrderVersionInput,
): Promise<OrderStatusMutationResult> {
  return transitionOrder(context, input, 'CONFIRMED');
}

export function startOrderPreparation(
  context: OrderMutationContext,
  input: OrderVersionInput,
): Promise<OrderStatusMutationResult> {
  return transitionOrder(context, input, 'PREPARING');
}

export function markOrderReady(
  context: OrderMutationContext,
  input: OrderVersionInput,
): Promise<OrderStatusMutationResult> {
  return transitionOrder(context, input, 'READY');
}

export function dispatchOrder(
  context: OrderMutationContext,
  input: DispatchOrderInput,
): Promise<OrderStatusMutationResult> {
  return transitionOrder(context, input, 'OUT_FOR_DELIVERY', input.courierId);
}

export function completeOrder(
  context: OrderMutationContext,
  { method, cashHolder, ...input }: CompleteOrderInput,
): Promise<OrderStatusMutationResult> {
  const completing = { ...context, cashHolder };
  if (!method) return transitionOrder(completing, input, 'DELIVERED');
  return getDb().$transaction(async (tx) => {
    const order = await getOrderSnapshot(tx, completing, input.orderId);
    assertExpectedVersion(order, input.expectedVersion);
    if (order.modality === 'DINE_IN') {
      throw new BusinessRuleError('Servir não registra o pagamento. Receba pela conta da mesa.');
    }
    const receiptMethod = await resolveReceiptMethod(tx, order, method);
    if (receiptMethod !== 'PIX') {
      return transitionOrderInTransaction(tx, { ...completing, receiptMethod }, input, 'DELIVERED');
    }
    // O Pix é confirmado antes: um pedido em Pix só pode ser concluído já pago.
    const paid = await confirmManualPaymentInTransaction(tx, completing, { ...input, method });
    const completed = await transitionOrderInTransaction(
      tx,
      { ...completing, originalMethod: order.paymentMethod },
      { ...input, expectedVersion: paid.version },
      'DELIVERED',
    );
    return {
      ...completed,
      paymentUpdated: true,
      outboxEventIds: [...paid.outboxEventIds, ...completed.outboxEventIds],
    };
  });
}

export function cancelOrder(
  context: OrderMutationContext,
  input: CancelOrderInput,
): Promise<OrderStatusMutationResult> {
  return getDb().$transaction((tx) => cancelOrderInTransaction(tx, context, input));
}

export async function cancelOrderInTransaction(
  tx: Prisma.TransactionClient,
  context: OrderMutationContext,
  input: CancelOrderInput,
): Promise<OrderStatusMutationResult> {
  const order = await getOrderSnapshot(tx, context, input.orderId);
  assertExpectedVersion(order, input.expectedVersion);
  assertOrderTransition(order, 'CANCELLED');
  if (order.modality === 'DELIVERY' && order.courierId && (await program(tx, context))) {
    await lockStore(tx, context);
    await tx.courierStop.deleteMany({ where: { orderId: order.id } });
  }

  if (order.paymentStatus === 'PAID') {
    throw new BusinessRuleError('Um pedido pago precisa ser reembolsado antes do cancelamento.');
  }

  // Pagamento online já reembolsado (pelo painel ou no app do provedor) pode
  // encerrar o pedido; nos demais estados o provedor é a fonte da verdade.
  if (order.payment?.provider && order.paymentStatus !== 'REFUNDED') {
    throw new BusinessRuleError(
      'O pagamento online precisa ser cancelado ou expirar no provedor antes de cancelar o pedido.',
    );
  }

  const changedAt = new Date();
  const cancelPayment = ['PENDING', 'CUSTOMER_REPORTED_PAID', 'FAILED'].includes(
    order.paymentStatus,
  );
  const nextPaymentStatus = cancelPayment ? 'CANCELLED' : order.paymentStatus;
  if (cancelPayment) {
    assertPaymentTransition(
      {
        status: order.paymentStatus,
        method: order.paymentMethod,
        orderStatus: order.status,
        modality: order.modality,
      },
      'CANCEL',
    );
  }

  const updated = await tx.order.updateMany({
    where: {
      id: order.id,
      tenantId: context.tenantId,
      storeId: context.storeId,
      status: order.status,
      paymentStatus: order.paymentStatus,
      version: input.expectedVersion,
    },
    data: {
      status: 'CANCELLED',
      paymentStatus: nextPaymentStatus,
      statusChangedAt: changedAt,
      cancelledAt: changedAt,
      cancelledById: context.userId,
      cancellationReasonCode: input.reasonCode,
      cancellationNote: input.note,
      cancellationSource: 'DASHBOARD',
      customerCancellationNoticeRequired: true,
      version: { increment: 1 },
    },
  });
  if (updated.count !== 1) conflict();

  if (cancelPayment) {
    await appendPaymentStatusHistory(tx, {
      tenantId: context.tenantId,
      storeId: context.storeId,
      orderId: order.id,
      paymentId: order.payment!.id,
      fromStatus: order.paymentStatus,
      toStatus: 'CANCELLED',
      changedById: context.userId,
      actorNameSnapshot: context.userName,
      source: 'DASHBOARD',
      reasonCode: input.reasonCode,
      note: input.note,
      orderVersionFrom: input.expectedVersion,
      orderVersionTo: input.expectedVersion + 1,
      createdAt: changedAt,
    });
    const paymentUpdated = await tx.payment.updateMany({
      where: {
        orderId: order.id,
        method: order.paymentMethod,
        status: order.paymentStatus,
      },
      data: { status: 'CANCELLED', cancelledAt: changedAt },
    });
    if (paymentUpdated.count !== 1) conflict();
  }

  if (order.couponReservation?.status === 'ACTIVE') {
    const reservationUpdated = await tx.couponReservation.updateMany({
      where: {
        id: order.couponReservation.id,
        orderId: order.id,
        status: 'ACTIVE',
      },
      data: { status: 'RELEASED', releasedAt: changedAt },
    });
    if (reservationUpdated.count !== 1) conflict();
  }
  await tx.storeOfferUsage.updateMany({
    where: { orderId: order.id, status: 'RESERVED' },
    data: { status: 'RELEASED', releasedAt: changedAt },
  });
  // Cupom já contado (pagamento manual ou Pix pago e reembolsado): o pedido
  // cancelado devolve o uso, senão o limite do cupom esgota com pedidos que não existiram.
  const consumedCoupons = await tx.couponUsage.findMany({
    where: { orderId: order.id },
    select: { id: true, couponId: true },
  });
  for (const usage of consumedCoupons) {
    await tx.couponUsage.delete({ where: { id: usage.id } });
    await tx.coupon.updateMany({
      where: { id: usage.couponId, usageCount: { gt: 0 } },
      data: { usageCount: { decrement: 1 } },
    });
  }

  await createStatusHistory(tx, context, {
    orderId: order.id,
    fromStatus: order.status,
    toStatus: 'CANCELLED',
    reasonCode: input.reasonCode,
    note: input.note,
    versionFrom: input.expectedVersion,
    versionTo: input.expectedVersion + 1,
  });

  const statusAuditId = await orderAudit.writeOrderStatusAudit(tx, context, {
    orderId: order.id,
    action: 'ORDER_CANCELLED',
    previousStatus: order.status,
    nextStatus: 'CANCELLED',
    previousVersion: input.expectedVersion,
    nextVersion: input.expectedVersion + 1,
    reasonCode: input.reasonCode,
    hasNote: Boolean(input.note),
  });
  const orderEvent = await appendOrderOutboxEvent(tx, {
    tenantId: context.tenantId,
    storeId: context.storeId,
    orderId: order.id,
    auditLogId: statusAuditId,
    eventType: 'ORDER_CANCELLED',
    orderNumber: order.orderNumber,
    status: 'CANCELLED',
    paymentStatus: nextPaymentStatus,
    aggregateVersion: input.expectedVersion + 1,
    occurredAt: changedAt,
  });
  const outboxEventIds = [orderEvent.id];

  if (cancelPayment) {
    const paymentAuditId = await orderAudit.writePaymentAudit(tx, context, {
      orderId: order.id,
      paymentId: order.payment!.id,
      action: 'PAYMENT_CANCELLED',
      previousStatus: order.paymentStatus,
      nextStatus: 'CANCELLED',
      previousVersion: input.expectedVersion,
      nextVersion: input.expectedVersion + 1,
    });
    const paymentEvent = await appendOrderOutboxEvent(tx, {
      tenantId: context.tenantId,
      storeId: context.storeId,
      orderId: order.id,
      auditLogId: paymentAuditId,
      eventType: 'PAYMENT_UPDATED',
      orderNumber: order.orderNumber,
      status: 'CANCELLED',
      paymentStatus: 'CANCELLED',
      aggregateVersion: input.expectedVersion + 1,
      occurredAt: changedAt,
    });
    outboxEventIds.push(paymentEvent.id);
  }

  return {
    orderId: order.id,
    storeId: order.storeId,
    status: 'CANCELLED',
    paymentStatus: nextPaymentStatus,
    version: input.expectedVersion + 1,
    statusChangedAt: changedAt,
    paymentUpdated: cancelPayment,
    outboxEventIds,
    courier: affectedCourier(context, order.courierId),
  };
}

const REVERSIBLE_TRANSITIONS: Partial<Record<OrderStatus, OrderStatus>> = {
  CONFIRMED: 'PENDING',
  PREPARING: 'CONFIRMED',
  READY: 'PREPARING',
  OUT_FOR_DELIVERY: 'READY',
};

function revertedTimestampData(status: OrderStatus): Prisma.OrderUncheckedUpdateManyInput {
  switch (status) {
    case 'CONFIRMED':
      return { acceptedAt: null };
    case 'PREPARING':
      return { preparingAt: null };
    case 'READY':
      return { readyAt: null };
    case 'OUT_FOR_DELIVERY':
      return { dispatchedAt: null, courierId: null };
    case 'PENDING':
    case 'AWAITING_PAYMENT':
    case 'DELIVERED':
    case 'CANCELLED':
      return {};
  }
}

export async function undoLastOrderTransition(
  context: OrderMutationContext,
  input: OrderVersionInput,
): Promise<OrderStatusMutationResult> {
  return getDb().$transaction(async (tx) => {
    const order = await getOrderSnapshot(tx, context, input.orderId);
    assertExpectedVersion(order, input.expectedVersion);
    const latestChange = await tx.orderStatusHistory.findFirst({
      where: { orderId: order.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const previousStatus = REVERSIBLE_TRANSITIONS[order.status];
    if (order.status === 'OUT_FOR_DELIVERY' && order.courierId)
      await assignStop(tx, context, order.id, null);
    const isRecent = latestChange
      ? Date.now() - latestChange.createdAt.getTime() <= UNDO_WINDOW_MS
      : false;

    if (
      !latestChange ||
      !previousStatus ||
      latestChange.fromStatus !== previousStatus ||
      latestChange.toStatus !== order.status ||
      latestChange.changedById !== context.userId ||
      latestChange.source !== 'DASHBOARD' ||
      latestChange.isUndo ||
      latestChange.versionFrom !== input.expectedVersion - 1 ||
      latestChange.versionTo !== input.expectedVersion ||
      !isRecent
    ) {
      throw new OrderUndoNotAllowedError();
    }

    const changedAt = new Date();
    const updated = await tx.order.updateMany({
      where: {
        id: order.id,
        tenantId: context.tenantId,
        storeId: context.storeId,
        status: order.status,
        paymentStatus: order.paymentStatus,
        version: input.expectedVersion,
      },
      data: {
        status: previousStatus,
        statusChangedAt: changedAt,
        version: { increment: 1 },
        ...revertedTimestampData(order.status),
      },
    });
    if (updated.count !== 1) conflict();

    await createStatusHistory(tx, context, {
      orderId: order.id,
      fromStatus: order.status,
      toStatus: previousStatus,
      note: 'Alteração desfeita pelo painel',
      isUndo: true,
      revertsHistoryId: latestChange.id,
      versionFrom: input.expectedVersion,
      versionTo: input.expectedVersion + 1,
    });

    const statusAuditId = await orderAudit.writeOrderStatusAudit(tx, context, {
      orderId: order.id,
      action: 'ORDER_TRANSITION_UNDONE',
      previousStatus: order.status,
      nextStatus: previousStatus,
      previousVersion: input.expectedVersion,
      nextVersion: input.expectedVersion + 1,
      revertedHistoryId: latestChange.id,
    });
    const orderEvent = await appendOrderOutboxEvent(tx, {
      tenantId: context.tenantId,
      storeId: context.storeId,
      orderId: order.id,
      auditLogId: statusAuditId,
      eventType: 'ORDER_TRANSITION_UNDONE',
      orderNumber: order.orderNumber,
      status: previousStatus,
      paymentStatus: order.paymentStatus,
      aggregateVersion: input.expectedVersion + 1,
      occurredAt: changedAt,
    });

    return {
      orderId: order.id,
      storeId: order.storeId,
      status: previousStatus,
      paymentStatus: order.paymentStatus,
      version: input.expectedVersion + 1,
      statusChangedAt: changedAt,
      paymentUpdated: false,
      outboxEventIds: [orderEvent.id],
      courier: affectedCourier(context, order.courierId),
    };
  });
}
