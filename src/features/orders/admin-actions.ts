'use server';

import { hasTenantPermission, Permission } from '@/server/permissions';
import {
  actionSuccess,
  actionError,
  ConflictError,
  NotFoundError,
  type ActionResult,
  ValidationError,
} from '@/server/errors';
import { getDb } from '@/server/database/client';
import {
  completeCancellationAfterRefund,
  refundMercadoPagoPaymentForOrder,
  requestCancellationAfterRefund,
} from '@/server/services/mercado-pago-payment.service';
import {
  notifyCourierDeliveries,
  triggerOrderUpdated,
  triggerPaymentUpdated,
} from '@/lib/pusher/server';
import { requirePermission } from '@/server/auth';
import { findOwnDeliveryStoreId, reassignCourier } from '@/server/services/courier.service';
import type { OrderStatus, PaymentStatus } from '@prisma/client';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import {
  assignCourierInputSchema,
  cancelOrderInputSchema,
  dispatchOrderInputSchema,
  addInternalOrderNoteInputSchema,
  markPaymentFailedInputSchema,
  orderStatusInputSchema,
  orderVersionInputSchema,
  refundPaymentInputSchema,
  type CancelOrderInput,
  type OrderVersionInput,
} from './schemas';
import * as workflowService from '@/server/services/order-workflow.service';
import * as paymentService from '@/server/services/order-payment.service';
import type {
  OrderMutationContext,
  OrderStatusMutationResult,
} from '@/server/services/order-mutation.types';
import { z } from 'zod';
import { dispatchCommittedOrderEvents } from '@/server/services/order-event-dispatch.service';
import { addOrderInternalNote } from '@/server/services/order-internal-note.service';

// =============================================================================
// Ordens — Admin Server Actions
// =============================================================================

export interface OrderActionData {
  orderId: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  version: number;
  notificationPending: boolean;
}

export interface OrderStatusActionData extends OrderActionData {
  statusChangedAt: string;
}

export interface InternalOrderNoteActionData extends OrderActionData {
  noteId: string;
}

function parseActionInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      'Os dados enviados para atualizar o pedido são inválidos.',
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
  return parsed.data;
}

function mutationContext(
  context: Awaited<ReturnType<typeof requireActiveStoreContext>>,
): OrderMutationContext {
  return {
    tenantId: context.session.tenantId,
    storeId: context.store.id,
    userId: context.session.userId,
    userName: context.session.name,
    canConfirmPayment: hasTenantPermission(context.session, Permission.CONFIRM_MANUAL_PAYMENT),
    canRefundPayment: hasTenantPermission(context.session, Permission.REFUND_PAYMENT),
  };
}

async function publishMutation(
  result: workflowService.OrderMutationResult,
  publishOrder: boolean,
  notifyCustomer = true,
): Promise<boolean> {
  if (result.status === 'READY') {
    const shifts = await getDb().courierShift.findMany({
      where: { storeId: result.storeId, closedAt: null, requestedAt: null },
    });
    await Promise.allSettled(shifts.map((s) => notifyCourierDeliveries(s.tenantId, s.userId)));
  }
  if (result.courier) {
    await notifyCourierDeliveries(result.courier.tenantId, result.courier.userId);
  }
  const dispatch = await dispatchCommittedOrderEvents({
    eventIds: result.outboxEventIds,
    publishDirect: async () => {
      const publications: Promise<unknown>[] = [];
      if (publishOrder) {
        publications.push(
          triggerOrderUpdated(result.storeId, result.orderId, result.status, { notifyCustomer }),
        );
      }
      if (result.paymentUpdated) {
        publications.push(
          triggerPaymentUpdated(result.storeId, result.orderId, result.paymentStatus),
        );
      }
      const outcomes = await Promise.allSettled(publications);
      const failed = outcomes.find((outcome) => outcome.status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
    },
  });
  return dispatch.notificationPending;
}

async function runStatusAction<Input extends OrderVersionInput & { expectedStoreId?: string }>(
  rawInput: unknown,
  permission: Permission,
  operation: (
    context: OrderMutationContext,
    input: Omit<Input, 'expectedStoreId'>,
  ) => Promise<OrderStatusMutationResult>,
  schema: z.ZodType<Input>,
): Promise<ActionResult<OrderStatusActionData>> {
  try {
    const { expectedStoreId, ...input } = parseActionInput(schema, rawInput);
    const context = expectedStoreId
      ? await requireActiveStoreContext(permission, expectedStoreId)
      : await requireActiveStoreContext(permission);
    const result = await operation(mutationContext(context), input);
    const notificationPending = await publishMutation(result, true);
    return actionSuccess({
      ...result,
      statusChangedAt: result.statusChangedAt.toISOString(),
      notificationPending,
    });
  } catch (error) {
    return actionError(error);
  }
}

export async function acceptOrderAction(
  input: unknown,
): Promise<ActionResult<OrderStatusActionData>> {
  return runStatusAction(
    input,
    Permission.ACCEPT_ORDERS,
    workflowService.acceptOrder,
    orderStatusInputSchema,
  );
}

export async function startOrderPreparationAction(
  input: unknown,
): Promise<ActionResult<OrderStatusActionData>> {
  return runStatusAction(
    input,
    Permission.OPERATE_KITCHEN,
    workflowService.startOrderPreparation,
    orderStatusInputSchema,
  );
}

export async function markOrderReadyAction(
  input: unknown,
): Promise<ActionResult<OrderStatusActionData>> {
  return runStatusAction(
    input,
    Permission.OPERATE_KITCHEN,
    workflowService.markOrderReady,
    orderStatusInputSchema,
  );
}

export async function dispatchOrderAction(
  input: unknown,
): Promise<ActionResult<OrderStatusActionData>> {
  return runStatusAction(
    input,
    Permission.UPDATE_ORDER_STATUS,
    workflowService.dispatchOrder,
    dispatchOrderInputSchema,
  );
}

/** Troca o entregador de um pedido que já saiu. */
export async function assignCourierAction(
  rawInput: unknown,
): Promise<ActionResult<{ courier: { id: string; name: string } | null }>> {
  try {
    const input = parseActionInput(assignCourierInputSchema, rawInput);
    const { session, store } = await requireActiveStoreContext(Permission.UPDATE_ORDER_STATUS);
    const { previousCourierId, courier } = await reassignCourier(
      { tenantId: session.tenantId, storeId: store.id, userId: session.userId },
      input,
    );
    const affected = new Set([previousCourierId, courier?.id].filter((id) => id != null));
    await Promise.all([...affected].map((id) => notifyCourierDeliveries(session.tenantId, id)));
    return actionSuccess({ courier });
  } catch (error) {
    return actionError(error);
  }
}

/** O entregador conclui a própria entrega e confirma o que recebeu na porta. */
export async function completeOwnDeliveryAction(
  rawInput: unknown,
): Promise<ActionResult<{ orderId: string }>> {
  try {
    const input = parseActionInput(orderVersionInputSchema, rawInput);
    const session = await requirePermission(Permission.DELIVER_ORDERS);
    const result = await workflowService.completeOrder(
      {
        tenantId: session.tenantId,
        storeId: await findOwnDeliveryStoreId(session, input.orderId),
        userId: session.userId,
        userName: session.name,
        // Vale só para este pedido, que o serviço confere estar no nome dele.
        canConfirmPayment: true,
        canRefundPayment: false,
        onlyCourierId: session.userId,
      },
      input,
    );
    await publishMutation(result, true);
    return actionSuccess({ orderId: result.orderId });
  } catch (error) {
    return actionError(error);
  }
}

export async function completeOrderAction(
  input: unknown,
): Promise<ActionResult<OrderStatusActionData>> {
  return runStatusAction(
    input,
    Permission.COMPLETE_ORDERS,
    workflowService.completeOrder,
    orderStatusInputSchema.extend({ cashHolder: z.enum(['store', 'courier']).optional() }),
  );
}

export async function cancelOrderAction(
  rawInput: unknown,
): Promise<ActionResult<OrderStatusActionData>> {
  try {
    const input: CancelOrderInput = parseActionInput(cancelOrderInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.CANCEL_ORDERS);
    const result = await workflowService.cancelOrder(mutationContext(context), input);
    const notificationPending = await publishMutation(result, true);
    return actionSuccess({
      ...result,
      statusChangedAt: result.statusChangedAt.toISOString(),
      notificationPending,
    });
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Pedido pago pelo Pix automático: reembolsa no Mercado Pago e, com o
 * reembolso confirmado, cancela o pedido com o motivo escolhido.
 */
export async function refundOnlineAndCancelOrderAction(
  rawInput: unknown,
): Promise<ActionResult<OrderStatusActionData | { refundPending: true }>> {
  try {
    const input: CancelOrderInput = parseActionInput(cancelOrderInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.CANCEL_ORDERS);
    if (!hasTenantPermission(context.session, Permission.REFUND_PAYMENT)) {
      throw new ValidationError('Seu perfil não pode reembolsar pagamentos.');
    }
    const scope = {
      tenantId: context.session.tenantId,
      storeId: context.store.id,
      orderId: input.orderId,
    };
    const current = await getOrderVersion(scope);
    if (current !== input.expectedVersion) {
      throw new ConflictError('O pedido mudou. Atualize a tela e tente de novo.');
    }
    const refund = await refundMercadoPagoPaymentForOrder(scope);
    if (refund?.eventIds.length) {
      await dispatchCommittedOrderEvents({
        eventIds: refund.eventIds,
        publishDirect: async () => {
          await triggerPaymentUpdated(refund.storeId, refund.orderId, refund.paymentStatus);
        },
      });
    }
    const afterRefund = await getOrderSnapshotForCancel(scope);
    if (afterRefund.paymentStatus !== 'REFUNDED') {
      // Reembolso aceito mas ainda processando: guarda o cancelamento para ser
      // concluído sozinho quando o Mercado Pago confirmar (webhook/consulta).
      await requestCancellationAfterRefund(scope, {
        reasonCode: input.reasonCode,
        note: input.note,
        userId: context.session.userId,
        userName: context.session.name,
      });
      // A confirmação pode ter chegado entre o pedido de estorno e a gravação.
      const eventIds = await completeCancellationAfterRefund(input.orderId);
      if (eventIds.length) {
        await dispatchCommittedOrderEvents({
          eventIds,
          publishDirect: async () => {
            await triggerOrderUpdated(context.store.id, input.orderId, 'CANCELLED', {
              notifyCustomer: true,
            });
          },
        });
      }
      return actionSuccess({ refundPending: true as const });
    }
    const result = await workflowService.cancelOrder(mutationContext(context), {
      ...input,
      expectedVersion: afterRefund.version,
    });
    const notificationPending = await publishMutation(result, true);
    return actionSuccess({
      ...result,
      statusChangedAt: result.statusChangedAt.toISOString(),
      notificationPending,
    });
  } catch (error) {
    return actionError(error);
  }
}

async function getOrderVersion(scope: { tenantId: string; storeId: string; orderId: string }) {
  return (await getOrderSnapshotForCancel(scope)).version;
}

async function getOrderSnapshotForCancel(scope: {
  tenantId: string;
  storeId: string;
  orderId: string;
}) {
  const order = await getDb().order.findFirst({
    where: { id: scope.orderId, tenantId: scope.tenantId, storeId: scope.storeId },
    select: { version: true, paymentStatus: true },
  });
  if (!order) throw new NotFoundError('Pedido');
  return order;
}

export async function undoLastOrderTransitionAction(
  input: unknown,
): Promise<ActionResult<OrderStatusActionData>> {
  return runStatusAction(
    input,
    Permission.OPERATE_KITCHEN,
    workflowService.undoLastOrderTransition,
    orderStatusInputSchema,
  );
}

export async function confirmPaymentAction(
  rawInput: unknown,
): Promise<ActionResult<OrderActionData>> {
  try {
    const input = parseActionInput(orderVersionInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.CONFIRM_MANUAL_PAYMENT);
    const result = await paymentService.confirmManualPayment(mutationContext(context), input);
    const notificationPending = await publishMutation(result, false);
    return actionSuccess({ ...result, notificationPending });
  } catch (error) {
    return actionError(error);
  }
}

export async function markPaymentFailedAction(
  rawInput: unknown,
): Promise<ActionResult<OrderActionData>> {
  try {
    const input = parseActionInput(markPaymentFailedInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.CONFIRM_MANUAL_PAYMENT);
    const result = await paymentService.markPaymentFailed(mutationContext(context), input);
    const notificationPending = await publishMutation(result, false);
    return actionSuccess({ ...result, notificationPending });
  } catch (error) {
    return actionError(error);
  }
}

export async function retryFailedPaymentAction(
  rawInput: unknown,
): Promise<ActionResult<OrderActionData>> {
  try {
    const input = parseActionInput(orderVersionInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.CONFIRM_MANUAL_PAYMENT);
    const result = await paymentService.retryFailedPayment(mutationContext(context), input);
    const notificationPending = await publishMutation(result, false);
    return actionSuccess({ ...result, notificationPending });
  } catch (error) {
    return actionError(error);
  }
}

export async function refundPaymentAction(
  rawInput: unknown,
): Promise<ActionResult<OrderActionData>> {
  try {
    const input = parseActionInput(refundPaymentInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.REFUND_PAYMENT);
    const result = await paymentService.refundPayment(mutationContext(context), input);
    const notificationPending = await publishMutation(result, false);
    return actionSuccess({ ...result, notificationPending });
  } catch (error) {
    return actionError(error);
  }
}

export async function addInternalOrderNoteAction(
  rawInput: unknown,
): Promise<ActionResult<InternalOrderNoteActionData>> {
  try {
    const input = parseActionInput(addInternalOrderNoteInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.ADD_INTERNAL_ORDER_NOTE);
    const result = await addOrderInternalNote(mutationContext(context), input);
    const notificationPending = await publishMutation(result, true, false);
    return actionSuccess({ ...result, notificationPending });
  } catch (error) {
    return actionError(error);
  }
}
