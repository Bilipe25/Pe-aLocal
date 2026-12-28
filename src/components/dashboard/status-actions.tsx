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
import { Check, Loader2, RotateCcw } from 'lucide-react';
import type { OrderDetailsDTO } from '@/types/order-query';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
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
import {
  completionCopy,
  NETWORK_ERROR,
  paymentConfirmationCopy,
  showOrderActionError,
} from './order-action-error';
import { cn } from '@/lib/utils';
import { ORDER_ACTION_PRESENTATION } from './order-action-presentation';
import { ReceiveDialog, useReceiptOptions } from './receive-dialog';
import type { PaymentMethod } from '@/types';

interface OrderActionsInput {
  order: OrderDetailsDTO;
  storeId: string;
  /** O pedido mudou no servidor: o quadro atualiza a coluna dele. */
  onOrderChanged?: (orderId: string) => void;
  /** Mudou de etapa ou foi cancelado: o detalhe já pode fechar. */
  onDone?: () => void;
}

export type OrderActions = ReturnType<typeof useOrderActions>;

type OrderMutation = (input: {
  orderId: string;
  expectedVersion: number;
}) => Promise<ActionResult<OrderActionData>>;

/** Ações do pedido aberto, divididas entre rodapé, pagamento e menu do topo. */
export function useOrderActions({ order, storeId, onOrderChanged, onDone }: OrderActionsInput) {
  const cash = useCashHolder();
  const [loading, setLoading] = useState(false);
  const queryClient = useQueryClient();
  const { couriers, loadCouriers } = useCouriers(storeId, order.allowedActions.dispatch);
  const [choosingCourier, setChoosingCourier] = useState(false);
  const [canceling, setCanceling] = useState(false);

  function refreshOrderData() {
    return invalidateOperationalOrderData(queryClient, { storeId, orderId: order.id });
  }

  /** Atualiza o quadro na hora e só espera o detalhe deste pedido. */
  function settleConfirmed(
    data: OrderActionData & { statusChangedAt?: string },
    paymentMethod?: PaymentMethod,
  ) {
    applyConfirmedOrderTransition(queryClient, storeId, {
      orderId: data.orderId,
      status: data.status,
      paymentStatus: data.paymentStatus,
      paymentMethod,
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
    paymentMethod?: PaymentMethod,
  ): Promise<boolean> {
    const retry = () =>
      void handleMutation(mutation, successMessage, allowUndo, errorVerb, paymentMethod);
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
      await settleConfirmed(result.data, paymentMethod);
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
      onDone?.();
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

  async function handleFinancialMutation(
    mutation: (input: unknown) => Promise<ActionResult<OrderActionData>>,
    input: unknown,
    successMessage: string,
    errorVerb = 'atualizar o pagamento do pedido',
    paymentMethod?: PaymentMethod,
  ): Promise<boolean> {
    const retry = () =>
      void handleFinancialMutation(mutation, input, successMessage, errorVerb, paymentMethod);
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
      await settleConfirmed(result.data, paymentMethod);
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

  const refundOnline = Boolean(order.allowedActions.refundOnlineAndCancel);
  const canCancel = order.allowedActions.cancel || refundOnline;
  // Pedido novo é recusado no rodapé; depois do aceite, cancelar fica no menu.
  const refusing = order.allowedActions.accept;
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
          actionLabel: refusing ? 'recusar o pedido' : 'cancelar o pedido',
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
      toast.success(
        refundOnline
          ? `Pix devolvido e pedido ${refusing ? 'recusado' : 'cancelado'}.`
          : `Pedido ${refusing ? 'recusado' : 'cancelado'}.`,
      );
      if (result.data.notificationPending) {
        toast.warning('Cancelamento salvo. A atualização em tempo real está pendente.');
      }
      onOrderChanged?.(order.id);
      onDone?.();
      return true;
    } catch {
      showOrderActionError({
        orderNumber: order.orderNumber,
        actionLabel: refusing ? 'recusar o pedido' : 'cancelar o pedido',
        error: NETWORK_ERROR,
      });
      return false;
    } finally {
      setLoading(false);
    }
  }

  return {
    loading,
    refundOnline,
    canRefuse: canCancel && refusing,
    canCancelFromMenu: canCancel && !refusing,
    openCancel: () => setCanceling(true),
    accept: () =>
      handleMutation(
        acceptOrderAction,
        'Pedido aceito.',
        true,
        ORDER_ACTION_PRESENTATION.CONFIRM_ORDER.errorVerb,
      ),
    startPreparation: () =>
      handleMutation(
        startOrderPreparationAction,
        'Preparo iniciado.',
        true,
        ORDER_ACTION_PRESENTATION.START_PREPARATION.errorVerb,
      ),
    markReady: () =>
      handleMutation(
        markOrderReadyAction,
        'Pedido marcado como pronto.',
        true,
        ORDER_ACTION_PRESENTATION.MARK_ORDER_READY.errorVerb,
      ),
    dispatch: startDispatch,
    /** `method`: como o cliente pagou, quando a conclusão também recebe. */
    complete: (method?: PaymentMethod) =>
      handleMutation(
        (input) =>
          (order.modality === 'DELIVERY' ? cash.complete : completeOrderAction)(
            method ? { ...input, method } : input,
          ),
        order.modality === 'DINE_IN' ? 'Pedido servido na mesa.' : 'Pedido concluído.',
        false,
        ORDER_ACTION_PRESENTATION.COMPLETE_DELIVERY.errorVerb,
        method,
      ),
    confirmPayment: (method: PaymentMethod) =>
      handleFinancialMutation(
        confirmPaymentAction,
        { orderId: order.id, expectedVersion: order.version, method },
        'Pagamento confirmado.',
        ORDER_ACTION_PRESENTATION.CONFIRM_PAYMENT.errorVerb,
        method,
      ),
    paymentFailed: handlePaymentFailed,
    retryPayment: () =>
      handleFinancialMutation(
        retryFailedPaymentAction,
        { orderId: order.id, expectedVersion: order.version },
        'Pagamento reaberto para análise.',
      ),
    refund: handleRefund,
    dialogs: (
      <>
        {cash.dialog}
        <CourierDialog
          open={choosingCourier}
          onOpenChange={setChoosingCourier}
          orderNumber={order.orderNumber}
          couriers={couriers}
          noneLabel="Despachar sem entregador"
          onChoose={dispatch}
        />
        {canCancel ? (
          <CancelOrderDialog
            open={canceling}
            onOpenChange={setCanceling}
            orderNumber={order.orderNumber}
            onConfirm={handleCancel}
            refundOnline={refundOnline}
            refusing={refusing}
          />
        ) : null}
      </>
    ),
  };
}

const COMPLETE_PRESENTATION = {
  DELIVERY: ORDER_ACTION_PRESENTATION.COMPLETE_DELIVERY,
  PICKUP: ORDER_ACTION_PRESENTATION.COMPLETE_PICKUP,
  DINE_IN: ORDER_ACTION_PRESENTATION.COMPLETE_DINE_IN,
};

const FOOTER_BUTTON = 'h-12 min-h-12 rounded-xl text-base font-bold';

/** Por que o pedido não avança por aqui, quando falta algo antes. */
function footerNote(order: OrderDetailsDTO, courierRecorded: boolean) {
  const pixPending = order.payment.method === 'PIX' && order.payment.status !== 'PAID';
  if (courierRecorded) {
    const courier = order.courier?.name.trim().split(/\s+/)[0] ?? 'O entregador';
    return `${courier} já registrou esta entrega. Ela é concluída sozinha em instantes.`;
  }
  if (order.status === 'AWAITING_PAYMENT') return 'Aguardando o cliente pagar o Pix.';
  if (!pixPending || !['READY', 'OUT_FOR_DELIVERY'].includes(order.status)) return null;
  if (order.allowedActions.dispatch) return 'O Pix deste pedido ainda não foi confirmado.';
  return order.allowedActions.confirmPayment
    ? 'Confira o Pix, na parte de pagamento, para concluir o pedido.'
    : 'Falta confirmar o Pix para concluir o pedido.';
}

/** Rodapé do detalhe: uma ação principal e, no pedido novo, "Recusar". */
export function OrderFooterActions({
  order,
  actions,
  courierRecorded = false,
}: {
  order: OrderDetailsDTO;
  actions: OrderActions;
  /** O entregador já registrou a entrega: vale o registro dele. */
  courierRecorded?: boolean;
}) {
  const { allowedActions } = order;
  const receiptOptions = useReceiptOptions(order.modality, order.payment.method);
  const note = footerNote(order, courierRecorded);
  const complete = allowedActions.complete && !courierRecorded;
  const direct = allowedActions.accept
    ? { ...ORDER_ACTION_PRESENTATION.CONFIRM_ORDER, icon: Check, run: actions.accept }
    : allowedActions.startPreparation
      ? { ...ORDER_ACTION_PRESENTATION.START_PREPARATION, run: actions.startPreparation }
      : allowedActions.markReady
        ? { ...ORDER_ACTION_PRESENTATION.MARK_ORDER_READY, run: actions.markReady }
        : allowedActions.dispatch
          ? { ...ORDER_ACTION_PRESENTATION.DISPATCH_FOR_DELIVERY, run: actions.dispatch }
          : null;
  const main = direct ?? (complete ? COMPLETE_PRESENTATION[order.modality] : null);
  if (!main && !note) return null;
  const receives = order.modality !== 'DINE_IN' && order.payment.status === 'PENDING';
  const copy = (method: PaymentMethod | null) =>
    completionCopy({
      orderNumber: order.orderNumber,
      modality: order.modality,
      total: order.payment.amount ?? order.totals.total,
      paymentMethod: method ?? order.payment.method,
      paymentStatus: order.payment.status,
      change: method === order.payment.method ? order.payment.change : null,
      courierName: order.courier?.name,
    });

  const Icon = direct && 'icon' in direct ? direct.icon : null;
  const button = main ? (
    <Button
      type="button"
      disabled={actions.loading}
      aria-busy={actions.loading}
      onClick={direct ? () => void direct.run() : undefined}
      className={cn(FOOTER_BUTTON, 'min-w-0 flex-1', main.className)}
    >
      {actions.loading ? (
        <Loader2 className="animate-spin" aria-hidden="true" />
      ) : Icon ? (
        <Icon aria-hidden="true" />
      ) : null}
      {actions.loading ? 'Enviando…' : main.label}
    </Button>
  ) : null;

  return (
    <footer
      className="order-detail-footer border-border bg-surface sticky bottom-0 z-10 shrink-0 space-y-2 border-t px-3 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:px-4 print:hidden"
      data-order-print-hide
    >
      {note ? <p className="text-text-secondary text-sm">{note}</p> : null}
      {button ? (
        <div className="flex gap-2.5">
          {actions.canRefuse ? (
            <Button
              type="button"
              variant="outline"
              disabled={actions.loading}
              onClick={actions.openCancel}
              className={cn(FOOTER_BUTTON, 'shrink-0 px-5')}
            >
              Recusar
            </Button>
          ) : null}
          {direct ? (
            button
          ) : receives ? (
            <ReceiveDialog
              options={receiptOptions}
              agreed={order.payment.method}
              copy={copy}
              confirmClassName={main?.className}
              onConfirm={actions.complete}
              trigger={button}
            />
          ) : (
            <ConfirmDialog
              {...copy(order.payment.method)}
              confirmClassName={main?.className}
              onConfirm={() => actions.complete()}
              trigger={button}
            />
          )}
        </div>
      ) : null}
    </footer>
  );
}

/**
 * Pix: conferir aqui. Dinheiro e cartão entram ao concluir; só a mesa e o cartão
 * no balcão podem ser recebidos antes, por fora da conclusão.
 */
export function OrderPaymentActions({
  order,
  actions,
}: {
  order: OrderDetailsDTO;
  actions: OrderActions;
}) {
  const { allowedActions, payment } = order;
  const receiptOptions = useReceiptOptions(order.modality, payment.method);
  const pix = payment.method === 'PIX';
  const registersHere =
    order.modality === 'DINE_IN' || (order.modality === 'PICKUP' && payment.method !== 'CASH');
  const canConfirm = allowedActions.confirmPayment && (pix || registersHere);
  if (
    !canConfirm &&
    !allowedActions.markPaymentFailed &&
    !allowedActions.retryPayment &&
    !allowedActions.refundPayment
  ) {
    return null;
  }
  const total = payment.amount ?? order.totals.total;
  return (
    <div className="mt-3 flex flex-wrap gap-2" data-order-print-hide>
      {canConfirm ? (
        <ReceiveDialog
          options={receiptOptions}
          // Na mesa a forma do pedido é provisória: quem recebe escolhe.
          agreed={order.modality === 'DINE_IN' ? null : payment.method}
          copy={(paymentMethod) =>
            paymentConfirmationCopy({ orderNumber: order.orderNumber, total, paymentMethod })
          }
          confirmClassName={ORDER_ACTION_PRESENTATION.CONFIRM_PAYMENT.className}
          onConfirm={actions.confirmPayment}
          trigger={
            <Button
              type="button"
              disabled={actions.loading}
              className={cn(
                'h-11 flex-1 font-bold',
                ORDER_ACTION_PRESENTATION.CONFIRM_PAYMENT.className,
              )}
            >
              {pix ? 'Conferir' : 'Registrar recebimento'}
            </Button>
          }
        />
      ) : null}
      {allowedActions.markPaymentFailed ? (
        <PaymentDecisionDialog
          kind="failure"
          orderNumber={order.orderNumber}
          total={order.totals.total}
          onConfirm={actions.paymentFailed}
          trigger={
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1"
              disabled={actions.loading}
            >
              Não encontrei
            </Button>
          }
        />
      ) : null}
      {allowedActions.retryPayment ? (
        <ConfirmDialog
          title="Reabrir análise do pagamento?"
          description="O pagamento voltará a ficar pendente para uma nova análise."
          confirmLabel="Reabrir análise"
          confirmClassName={ORDER_ACTION_PRESENTATION.CONFIRM_PAYMENT.className}
          onConfirm={actions.retryPayment}
          trigger={
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1"
              disabled={actions.loading}
            >
              <RotateCcw aria-hidden="true" /> Reabrir pagamento
            </Button>
          }
        />
      ) : null}
      {allowedActions.refundPayment ? (
        <PaymentDecisionDialog
          kind="refund"
          askMethod={allowedActions.askRefundMethod}
          orderNumber={order.orderNumber}
          total={total}
          onConfirm={actions.refund}
          trigger={
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1"
              disabled={actions.loading}
            >
              Registrar reembolso
            </Button>
          }
        />
      ) : null}
    </div>
  );
}
