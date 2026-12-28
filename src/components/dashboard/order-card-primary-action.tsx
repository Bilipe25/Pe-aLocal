'use client';

import { useCashHolder } from '@/features/deliveries/components/cash-holder';
import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  acceptOrderAction,
  completeOrderAction,
  confirmPaymentAction,
  dispatchOrderAction,
  markOrderReadyAction,
  startOrderPreparationAction,
  undoLastOrderTransitionAction,
  type OrderActionData,
} from '@/features/orders/admin-actions';
import { useCouriers } from '@/hooks/use-couriers';
import { invalidateOperationalOrderData } from '@/lib/query/invalidation';
import { applyConfirmedOrderTransition } from '@/lib/query/order-cache';
import {
  getNextOperationalAction,
  type OrderOperationalAction,
} from '@/domain/orders/order-workflow';
import type { OrderBoardItemDTO, OrderQueueItemDTO } from '@/types/order-query';
import type { ActionResult } from '@/server/errors';
import type { PaymentMethod } from '@/types';
import { CourierDialog } from './courier-dialog';
import {
  completionCopy,
  NETWORK_ERROR,
  paymentConfirmationCopy,
  showOrderActionError,
} from './order-action-error';
import { ORDER_ACTION_PRESENTATION } from './order-action-presentation';
import { ReceiveDialog, useReceiptOptions } from './receive-dialog';

type OrderMutation = (input: {
  orderId: string;
  expectedVersion: number;
  courierId?: string | null;
  method?: PaymentMethod;
}) => Promise<ActionResult<OrderActionData>>;

const ACTIONS: Partial<Record<OrderOperationalAction, OrderMutation>> = {
  CONFIRM_ORDER: acceptOrderAction,
  START_PREPARATION: startOrderPreparationAction,
  MARK_ORDER_READY: markOrderReadyAction,
  DISPATCH_FOR_DELIVERY: dispatchOrderAction,
  COMPLETE_PICKUP: completeOrderAction,
  COMPLETE_DINE_IN: completeOrderAction,
  COMPLETE_DELIVERY: completeOrderAction,
  CONFIRM_PAYMENT: confirmPaymentAction,
};

function needsConfirmation(action: OrderOperationalAction) {
  return ['COMPLETE_PICKUP', 'COMPLETE_DINE_IN', 'COMPLETE_DELIVERY', 'CONFIRM_PAYMENT'].includes(
    action,
  );
}

export function OrderCardPrimaryAction({
  order,
  storeId,
  onChanged,
  onOrderChanged,
}: {
  order: OrderQueueItemDTO & Pick<OrderBoardItemDTO, 'change' | 'courierName'>;
  storeId: string;
  authorizationScope: string;
  onChanged?: () => void;
  onOrderChanged?: (orderId: string) => void;
}) {
  const cash = useCashHolder();
  const receiptOptions = useReceiptOptions(order.modality, order.paymentMethod);
  const [loading, setLoading] = useState(false);
  const queryClient = useQueryClient();
  const action = order.nextActionLabel
    ? getNextOperationalAction({
        status: order.status,
        modality: order.modality,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
      })
    : null;
  const mutation = action === 'COMPLETE_DELIVERY' ? cash.complete : action ? ACTIONS[action] : null;
  const dispatching = action === 'DISPATCH_FOR_DELIVERY';
  const { couriers, loadCouriers } = useCouriers(storeId, dispatching);
  const [choosingCourier, setChoosingCourier] = useState(false);

  async function refresh() {
    await invalidateOperationalOrderData(queryClient, { storeId, orderId: order.id });
  }

  /**
   * Mostra a etapa nova assim que o servidor confirma e recarrega o resto em
   * segundo plano. Esperar todas as consultas travava o botão por vários segundos.
   */
  function applyConfirmed(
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
    void refresh().catch(() => undefined);
  }

  async function undo(expectedVersion: number) {
    try {
      const result = await undoLastOrderTransitionAction({ orderId: order.id, expectedVersion });
      if (!result.success) {
        showOrderActionError({
          orderNumber: order.orderNumber,
          actionLabel: 'desfazer a alteração do pedido',
          error: result.error,
        });
        await refresh();
        return;
      }
      applyConfirmed(result.data);
      onOrderChanged?.(order.id);
      toast.success('Alteração desfeita.');
    } catch {
      showOrderActionError({
        orderNumber: order.orderNumber,
        actionLabel: 'desfazer a alteração do pedido',
        error: NETWORK_ERROR,
      });
    }
  }

  /** Com entregadores na equipe, pergunta quem leva; sem eles, despacha direto. */
  async function start() {
    if (!dispatching) return void execute();
    setLoading(true);
    const available = await loadCouriers();
    setLoading(false);
    if (available.length > 0) setChoosingCourier(true);
    else void execute();
  }

  async function execute(courierId?: string | null, method?: PaymentMethod) {
    if (!mutation || !action) return false;
    setLoading(true);
    try {
      const result = await mutation({
        orderId: order.id,
        expectedVersion: order.version,
        ...(courierId ? { courierId } : {}),
        ...(method ? { method } : {}),
      });
      if (!result.success) {
        showOrderActionError({
          orderNumber: order.orderNumber,
          actionLabel: ORDER_ACTION_PRESENTATION[action].errorVerb,
          error: result.error,
          retry: () => void execute(courierId, method),
        });
        if (result.error.code === 'CONFLICT') void refresh().catch(() => undefined);
        return false;
      }
      applyConfirmed(result.data, method);
      if (result.data.notificationPending) {
        toast.warning('Pedido atualizado. A notificação em tempo real está pendente.');
      }
      toast.success(
        `#${order.orderNumber}: ${ORDER_ACTION_PRESENTATION[action].successMessage}`,
        action === 'COMPLETE_PICKUP' ||
          action === 'COMPLETE_DINE_IN' ||
          action === 'COMPLETE_DELIVERY' ||
          action === 'CONFIRM_PAYMENT'
          ? undefined
          : {
              duration: 10_000,
              action: { label: 'Desfazer', onClick: () => void undo(result.data.version) },
            },
      );
      onOrderChanged?.(order.id);
      onChanged?.();
      return true;
    } catch {
      showOrderActionError({
        orderNumber: order.orderNumber,
        actionLabel: ORDER_ACTION_PRESENTATION[action].errorVerb,
        error: NETWORK_ERROR,
        retry: () => void execute(courierId, method),
      });
      return false;
    } finally {
      setLoading(false);
    }
  }

  if (!action || !mutation || !order.nextActionLabel) return null;
  const presentation = ORDER_ACTION_PRESENTATION[action];

  const button = (
    <Button
      type="button"
      size="sm"
      disabled={loading}
      aria-busy={loading}
      aria-label={loading ? undefined : `${presentation.label} #${order.orderNumber}`}
      onClick={needsConfirmation(action) ? undefined : () => void start()}
      className={`h-12 min-h-12 w-full rounded-[0.625rem] px-1.5 text-[0.9375rem] font-bold md:h-11 md:min-h-11 md:text-sm ${presentation.className}`}
    >
      {loading ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
      {loading ? (
        'Enviando…'
      ) : presentation.shortLabel ? (
        <>
          <span className="@min-[13rem]:hidden">{presentation.shortLabel}</span>
          <span className="hidden @min-[13rem]:inline">{presentation.label}</span>
        </>
      ) : (
        presentation.label
      )}
    </Button>
  );

  if (dispatching) {
    return (
      <>
        {button}
        <CourierDialog
          open={choosingCourier}
          onOpenChange={setChoosingCourier}
          orderNumber={order.orderNumber}
          couriers={couriers}
          noneLabel="Despachar sem entregador"
          onChoose={execute}
        />
      </>
    );
  }
  if (!needsConfirmation(action)) return button;

  // Servir a mesa e entregar pedido já pago não recebem nada.
  const receives =
    action === 'CONFIRM_PAYMENT' ||
    (action !== 'COMPLETE_DINE_IN' && order.paymentStatus === 'PENDING');
  const copy = (method: PaymentMethod | null) =>
    action === 'CONFIRM_PAYMENT'
      ? paymentConfirmationCopy({ ...order, paymentMethod: method })
      : completionCopy({
          ...order,
          paymentMethod: method ?? order.paymentMethod,
          change: method === order.paymentMethod ? order.change : null,
        });

  return (
    <>
      {cash.dialog}
      {receives ? (
        <ReceiveDialog
          options={receiptOptions}
          agreed={order.modality === 'DINE_IN' ? null : order.paymentMethod}
          copy={copy}
          confirmClassName={presentation.className}
          onConfirm={(method) => execute(null, method)}
          trigger={button}
        />
      ) : (
        <ConfirmDialog
          {...copy(order.paymentMethod)}
          confirmClassName={presentation.className}
          onConfirm={() => execute()}
          trigger={button}
        />
      )}
    </>
  );
}
