'use client';

import { useCashHolder } from '@/features/deliveries/components/cash-holder';
import { useState } from 'react';
import {
  acceptOrderAction,
  cancelOrderAction,
  refundOnlineAndCancelOrderAction,
  completeOrderAction,
  confirmPaymentAction,
  dispatchOrderAction,
  markOrderReadyAction,
  startOrderPreparationAction,
  markPaymentFailedAction,
  refundPaymentAction,
  retryFailedPaymentAction,
  undoLastOrderTransitionAction,
  type OrderActionData,
} from '@/features/orders/admin-actions';
import { Button } from '@/components/ui/button';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Package,
  RotateCcw,
  Truck,
  UtensilsCrossed,
} from 'lucide-react';
import type { OrderDetailsDTO } from '@/types/order-query';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Loader2 } from 'lucide-react';
import type { ActionResult } from '@/server/errors';
import type {
  CancelOrderInput,
  MarkPaymentFailedInput,
  RefundPaymentInput,
} from '@/features/orders/schemas';
import { useCouriers } from '@/hooks/use-couriers';
import { CancelOrderDialog } from './cancel-order-dialog';
import { invalidateOperationalOrderData } from '@/lib/query/invalidation';
import {
  applyConfirmedOrderTransition,
  refreshAfterConfirmedTransition,
} from '@/lib/query/order-cache';
import { CourierDialog } from './courier-dialog';
import { PaymentDecisionDialog } from './payment-decision-dialog';
import { NETWORK_ERROR, paymentConfirmationCopy, showOrderActionError } from './order-action-error';
import { ORDER_ACTION_PRESENTATION } from './order-action-presentation';

interface StatusActionsProps {
  order: OrderDetailsDTO;
  storeId: string;
  authorizationScope: string;
  onOrderChanged?: (orderId: string) => void;
}

type OrderMutation = (input: {
  orderId: string;
  expectedVersion: number;
}) => Promise<ActionResult<OrderActionData>>;

export function StatusActions({ order, storeId, onOrderChanged }: StatusActionsProps) {
  const cash = useCashHolder();
  const [loading, setLoading] = useState(false);
  const queryClient = useQueryClient();
  const { couriers, loadCouriers } = useCouriers(storeId, order.allowedActions.dispatch);
  const [choosingCourier, setChoosingCourier] = useState(false);

  function refreshOrderData() {
    return invalidateOperationalOrderData(queryClient, { storeId, orderId: order.id });
  }

  /** Atualiza o quadro na hora e só espera o detalhe deste pedido. */
  function settleConfirmed(data: OrderActionData & { statusChangedAt?: string }) {
    applyConfirmedOrderTransition(queryClient, storeId, {
      orderId: data.orderId,
      status: data.status,
      paymentStatus: data.paymentStatus,
      version: data.version,
      statusChangedAt: data.statusChangedAt,
    });
    return refreshAfterConfirmedTransition(queryClient, storeId);
  }

  async function handleMutation(
    mutation: OrderMutation,
    successMessage: string,
    allowUndo = true,
    errorVerb = 'atualizar o pedido',
  ): Promise<boolean> {
    const retry = () => void handleMutation(mutation, successMessage, allowUndo, errorVerb);
    setLoading(true);
    try {
      const result = await mutation({ orderId: order.id, expectedVersion: order.version });
      if (!result.success) {
        showOrderActionError({
          orderNumber: order.orderNumber,
          actionLabel: errorVerb,
          error: result.error,
          retry,
        });
        if (result.error.code === 'CONFLICT') {
          await refreshOrderData();
        }
        return false;
      }
      await settleConfirmed(result.data);
      if (result.data.notificationPending) {
        toast.warning('Operação concluída. A atualização em tempo real está pendente.');
      }
      toast.success(
        successMessage,
        allowUndo
          ? {
              duration: 10_000,
              action: {
                label: 'Desfazer',
                onClick: () => void handleUndo(result.data.version),
              },
            }
          : undefined,
      );
      onOrderChanged?.(order.id);
      return true;
    } catch {
      showOrderActionError({
        orderNumber: order.orderNumber,
        actionLabel: errorVerb,
        error: NETWORK_ERROR,
        retry,
      });
      return false;
    } finally {
      setLoading(false);
    }
  }

  async function handleUndo(expectedVersion: number) {
    setLoading(true);
    try {
      const result = await undoLastOrderTransitionAction({ orderId: order.id, expectedVersion });
      if (!result.success) {
        showOrderActionError({
          orderNumber: order.orderNumber,
          actionLabel: 'desfazer a alteração do pedido',
          error: result.error,
        });
        await refreshOrderData();
        return;
      }
      await settleConfirmed(result.data);
      toast.success('Alteração desfeita.');
      onOrderChanged?.(order.id);
    } catch {
      showOrderActionError({
        orderNumber: order.orderNumber,
        actionLabel: 'desfazer a alteração do pedido',
        error: NETWORK_ERROR,
      });
    } finally {
      setLoading(false);
    }
  }

  function dispatch(courierId: string | null = null) {
    return handleMutation(
      (input) => dispatchOrderAction(courierId ? { ...input, courierId } : input),
      'Pedido despachado.',
      true,
      ORDER_ACTION_PRESENTATION.DISPATCH_FOR_DELIVERY.errorVerb,
    );
  }

  /** Com entregadores na equipe, pergunta quem leva; sem eles, despacha direto. */
  async function startDispatch() {
    setLoading(true);
    const available = await loadCouriers();
    setLoading(false);
    if (available.length > 0) setChoosingCourier(true);
    else await dispatch();
  }

  async function handleConfirmPayment() {
    return handleFinancialMutation(
      confirmPaymentAction,
      { orderId: order.id, expectedVersion: order.version },
      'Pagamento confirmado.',
      ORDER_ACTION_PRESENTATION.CONFIRM_PAYMENT.errorVerb,
    );
  }

  async function handleFinancialMutation(
    mutation: (input: unknown) => Promise<ActionResult<OrderActionData>>,
    input: unknown,
    successMessage: string,
    errorVerb = 'atualizar o pagamento do pedido',
  ): Promise<boolean> {
    const retry = () => void handleFinancialMutation(mutation, input, successMessage, errorVerb);
    setLoading(true);
    try {
      const result = await mutation(input);
      if (!result.success) {
        showOrderActionError({
          orderNumber: order.orderNumber,
          actionLabel: errorVerb,
          error: result.error,
          retry,
        });
        if (result.error.code === 'CONFLICT') {
          await refreshOrderData();
        }
        return false;
      }
      toast.success(successMessage);
      if (result.data.notificationPending) {
        toast.warning('Pagamento salvo. A atualização em tempo real está pendente.');
      }
      await settleConfirmed(result.data);
      onOrderChanged?.(order.id);
      return true;
    } catch {
      showOrderActionError({
        orderNumber: order.orderNumber,
        actionLabel: errorVerb,
        error: NETWORK_ERROR,
        retry,
      });
      return false;
    } finally {
      setLoading(false);
    }
  }

  function handlePaymentFailed(
    reasonCode: MarkPaymentFailedInput['reasonCode'],
    note: string | undefined,
  ) {
    return handleFinancialMutation(
      markPaymentFailedAction,
      { orderId: order.id, expectedVersion: order.version, reasonCode, note },
      'Pagamento marcado como não identificado.',
    );
  }

  function handleRefund(
    reasonCode: RefundPaymentInput['reasonCode'],
    note: string | undefined,
    refundMethod: RefundPaymentInput['refundMethod'],
  ) {
    return handleFinancialMutation(
      refundPaymentAction,
      { orderId: order.id, expectedVersion: order.version, reasonCode, note, refundMethod },
      'Reembolso integral registrado.',
    );
  }

  const pixNeedsPayment = order.payment.method === 'PIX' && order.payment.status !== 'PAID';
  const paymentConfirmationTakesPriority = Boolean(
    pixNeedsPayment &&
    order.allowedActions.confirmPayment &&
    (order.status === 'READY' || order.status === 'OUT_FOR_DELIVERY'),
  );

  const refundOnline = Boolean(order.allowedActions.refundOnlineAndCancel);
  const hasWorkflowAction = Boolean(
    order.allowedActions.accept ||
    order.allowedActions.startPreparation ||
    order.allowedActions.markReady ||
    order.allowedActions.dispatch ||
    order.allowedActions.complete,
  );

  async function handleCancel(
    reasonCode: CancelOrderInput['reasonCode'],
    note: string | undefined,
  ) {
    setLoading(true);
    try {
      const input = { orderId: order.id, expectedVersion: order.version, reasonCode, note };
      const result = refundOnline
        ? await refundOnlineAndCancelOrderAction(input)
        : await cancelOrderAction(input);
      if (!result.success) {
        showOrderActionError({
          orderNumber: order.orderNumber,
          actionLabel: 'cancelar o pedido',
          error: result.error,
        });
        if (result.error.code === 'CONFLICT') {
          await refreshOrderData();
        }
        return false;
      }
      if ('refundPending' in result.data) {
        toast.success(
          'Reembolso solicitado ao Mercado Pago. O pedido será cancelado sozinho assim que ele confirmar.',
        );
        await refreshOrderData();
        return true;
      }
      await settleConfirmed(result.data);
      toast.success(refundOnline ? 'Pix reembolsado e pedido cancelado.' : 'Pedido cancelado.');
      if (result.data.notificationPending) {
        toast.warning('Cancelamento salvo. A atualização em tempo real está pendente.');
      }
      onOrderChanged?.(order.id);
      return true;
    } catch {
      showOrderActionError({
        orderNumber: order.orderNumber,
        actionLabel: 'cancelar o pedido',
        error: NETWORK_ERROR,
      });
      return false;
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="order-detail-status-actions flex flex-col gap-2">
      {paymentConfirmationTakesPriority ? (
        <p
          id="pix-payment-priority-hint"
          className="bg-warning-light text-warning order-1 flex items-start gap-2 rounded-lg px-2.5 py-2 text-sm"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {order.allowedActions.dispatch
              ? 'O Pix ainda está pendente. Confirme o pagamento antes do despacho sempre que possível; o pedido não poderá ser concluído sem essa confirmação.'
              : 'O Pix ainda está pendente. Confirme o pagamento para liberar a conclusão do pedido.'}
          </span>
        </p>
      ) : null}

      {/* Payment Action */}
      <div
        className={`order-detail-action-group order-detail-payment-actions flex flex-wrap items-center gap-2 ${
          paymentConfirmationTakesPriority ? 'order-2' : 'order-3'
        }`}
      >
        {order.allowedActions.confirmPayment && (
          <ConfirmDialog
            {...paymentConfirmationCopy({
              orderNumber: order.orderNumber,
              total: order.payment.amount ?? order.totals.total,
              paymentMethod: order.payment.method,
            })}
            onConfirm={handleConfirmPayment}
            trigger={
              <Button
                type="button"
                disabled={loading}
                aria-describedby={
                  paymentConfirmationTakesPriority ? 'pix-payment-priority-hint' : undefined
                }
                // Um só botão principal por vez: com "Aceitar"/"Iniciar preparo" na
                // tela, confirmar o pagamento fica secundário (contorno).
                variant={
                  paymentConfirmationTakesPriority || !hasWorkflowAction ? 'default' : 'outline'
                }
                className={
                  paymentConfirmationTakesPriority || !hasWorkflowAction
                    ? ORDER_ACTION_PRESENTATION.CONFIRM_PAYMENT.className
                    : undefined
                }
              >
                <CheckCircle2 aria-hidden="true" />
                {ORDER_ACTION_PRESENTATION.CONFIRM_PAYMENT.label}
              </Button>
            }
          />
        )}
        {order.allowedActions.markPaymentFailed && (
          <PaymentDecisionDialog
            kind="failure"
            orderNumber={order.orderNumber}
            total={order.totals.total}
            onConfirm={handlePaymentFailed}
            trigger={
              <Button type="button" variant="outline" className="text-error" disabled={loading}>
                Pagamento não identificado
              </Button>
            }
          />
        )}
        {order.allowedActions.retryPayment && (
          <ConfirmDialog
            title="Reabrir análise do pagamento?"
            description="O pagamento voltará a ficar pendente para uma nova análise."
            confirmLabel="Reabrir análise"
            onConfirm={() =>
              handleFinancialMutation(
                retryFailedPaymentAction,
                { orderId: order.id, expectedVersion: order.version },
                'Pagamento reaberto para análise.',
              )
            }
            trigger={
              <Button type="button" variant="outline" disabled={loading}>
                <RotateCcw aria-hidden="true" /> Reabrir pagamento
              </Button>
            }
          />
        )}
        {order.allowedActions.refundPayment && (
          <PaymentDecisionDialog
            kind="refund"
            askMethod={order.allowedActions.askRefundMethod}
            orderNumber={order.orderNumber}
            total={order.payment.amount ?? order.totals.total}
            onConfirm={handleRefund}
            trigger={
              <Button type="button" variant="outline" className="text-error" disabled={loading}>
                Registrar reembolso
              </Button>
            }
          />
        )}
      </div>

      {/* Status Actions */}
      <div
        className={`order-detail-action-group order-detail-primary-actions flex flex-wrap items-center gap-2 ${
          paymentConfirmationTakesPriority ? 'order-3' : 'order-1'
        }`}
      >
        {order.allowedActions.accept && (
          <Button
            onClick={() =>
              handleMutation(
                acceptOrderAction,
                'Pedido aceito.',
                true,
                ORDER_ACTION_PRESENTATION.CONFIRM_ORDER.errorVerb,
              )
            }
            disabled={loading}
            variant={paymentConfirmationTakesPriority ? 'outline' : 'default'}
            className={
              paymentConfirmationTakesPriority
                ? undefined
                : ORDER_ACTION_PRESENTATION.CONFIRM_ORDER.className
            }
          >
            <Check className="mr-2 h-4 w-4" />
            {ORDER_ACTION_PRESENTATION.CONFIRM_ORDER.label}
          </Button>
        )}

        {order.allowedActions.startPreparation && (
          <Button
            onClick={() =>
              handleMutation(
                startOrderPreparationAction,
                'Preparo iniciado.',
                true,
                ORDER_ACTION_PRESENTATION.START_PREPARATION.errorVerb,
              )
            }
            disabled={loading}
            variant={paymentConfirmationTakesPriority ? 'outline' : 'default'}
            className={
              paymentConfirmationTakesPriority
                ? undefined
                : ORDER_ACTION_PRESENTATION.START_PREPARATION.className
            }
          >
            <UtensilsCrossed className="mr-2 h-4 w-4" />
            {ORDER_ACTION_PRESENTATION.START_PREPARATION.label}
          </Button>
        )}

        {order.allowedActions.markReady && (
          <Button
            onClick={() =>
              handleMutation(
                markOrderReadyAction,
                'Pedido marcado como pronto.',
                true,
                ORDER_ACTION_PRESENTATION.MARK_ORDER_READY.errorVerb,
              )
            }
            disabled={loading}
            variant={paymentConfirmationTakesPriority ? 'outline' : 'default'}
            className={
              paymentConfirmationTakesPriority
                ? undefined
                : ORDER_ACTION_PRESENTATION.MARK_ORDER_READY.className
            }
          >
            <Package className="mr-2 h-4 w-4" />
            {ORDER_ACTION_PRESENTATION.MARK_ORDER_READY.label}
          </Button>
        )}

        {order.allowedActions.dispatch && (
          <Button
            onClick={() => void startDispatch()}
            disabled={loading}
            variant={paymentConfirmationTakesPriority ? 'outline' : 'default'}
            aria-describedby={
              paymentConfirmationTakesPriority ? 'pix-payment-priority-hint' : undefined
            }
            className={
              paymentConfirmationTakesPriority
                ? undefined
                : ORDER_ACTION_PRESENTATION.DISPATCH_FOR_DELIVERY.className
            }
          >
            <Truck className="mr-2 h-4 w-4" />
            {ORDER_ACTION_PRESENTATION.DISPATCH_FOR_DELIVERY.label}
          </Button>
        )}
        {cash.dialog}
        <CourierDialog
          open={choosingCourier}
          onOpenChange={setChoosingCourier}
          orderNumber={order.orderNumber}
          couriers={couriers}
          noneLabel="Despachar sem entregador"
          onChoose={dispatch}
        />

        {order.allowedActions.complete && (
          <ConfirmDialog
            title={`Concluir o pedido ${order.orderNumber}?`}
            description={
              pixNeedsPayment
                ? 'Confirme o pagamento Pix antes de concluir o pedido.'
                : 'Confirme depois que o cliente receber o pedido ou concluir a retirada.'
            }
            confirmLabel="Concluir pedido"
            onConfirm={() =>
              handleMutation(
                order.modality === 'DELIVERY' ? cash.complete : completeOrderAction,
                'Pedido concluído.',
                false,
                'concluir o pedido',
              )
            }
            trigger={
              <Button
                type="button"
                disabled={loading || pixNeedsPayment}
                variant={paymentConfirmationTakesPriority ? 'outline' : 'default'}
                className={
                  paymentConfirmationTakesPriority
                    ? undefined
                    : order.modality === 'PICKUP'
                      ? ORDER_ACTION_PRESENTATION.COMPLETE_PICKUP.className
                      : order.modality === 'DINE_IN'
                        ? ORDER_ACTION_PRESENTATION.COMPLETE_DINE_IN.className
                        : ORDER_ACTION_PRESENTATION.COMPLETE_DELIVERY.className
                }
              >
                <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
                {order.modality === 'PICKUP'
                  ? ORDER_ACTION_PRESENTATION.COMPLETE_PICKUP.label
                  : order.modality === 'DINE_IN'
                    ? ORDER_ACTION_PRESENTATION.COMPLETE_DINE_IN.label
                    : ORDER_ACTION_PRESENTATION.COMPLETE_DELIVERY.label}
              </Button>
            }
          />
        )}
      </div>
      {loading && (
        <span
          role="status"
          className="text-text-secondary order-4 inline-flex items-center gap-2 text-sm"
        >
          <Loader2 className="animate-spin" aria-hidden="true" /> Atualizando pedido…
        </span>
      )}
      {order.allowedActions.cancel || refundOnline ? (
        <div className="order-detail-cancel-action border-border order-5 flex justify-end border-t pt-1.5">
          <CancelOrderDialog
            orderNumber={order.orderNumber}
            onConfirm={handleCancel}
            refundOnline={refundOnline}
            trigger={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={loading}
                className="text-error hover:bg-error-light hover:text-error"
              >
                {refundOnline ? 'Reembolsar e cancelar' : 'Cancelar pedido'}
              </Button>
            }
          />
        </div>
      ) : null}
    </div>
  );
}
