'use client';

import type { OrderStatus, PaymentStatus } from '@prisma/client';
import type { LucideIcon } from 'lucide-react';
import {
  Banknote,
  Bike,
  Check,
  CheckCircle2,
  Clock,
  Package,
  Receipt,
  ShoppingBag,
  TriangleAlert,
  Utensils,
  MessageSquareText,
} from 'lucide-react';
import type { ReactNode } from 'react';

import {
  formatElapsedMinutes,
  formatPromisedFulfillment,
  formatSlaAlertLabel,
} from '@/domain/orders/order-time';
import { formatPaymentCollection, getPaymentCollection } from '@/domain/orders/payment-collection';
import { formatScheduledSlotLabel } from '@/features/stores/scheduling';
import { useMinuteClock } from '@/hooks/use-minute-clock';
import { cn, formatCurrency } from '@/lib/utils';
import type {
  OrderBoardItemDTO,
  OrderOperationalAlertDTO,
  OrderOperationalSlaConfigDTO,
  OrderQueueItemDTO,
} from '@/types/order-query';
import { OrderSlaIndicator } from './order-sla-indicator';

export const statusMap: Record<OrderStatus, { label: string; color: string; icon: LucideIcon }> = {
  PENDING: { label: 'Novo', color: 'bg-warning-light text-warning', icon: Clock },
  AWAITING_PAYMENT: {
    label: 'Aguardando pagamento',
    color: 'bg-warning-light text-warning',
    icon: Receipt,
  },
  CONFIRMED: { label: 'Confirmado', color: 'bg-info-light text-info', icon: CheckCircle2 },
  PREPARING: { label: 'Em preparo', color: 'bg-brand-50 text-brand-700', icon: Package },
  READY: { label: 'Pronto', color: 'bg-success-light text-success', icon: CheckCircle2 },
  OUT_FOR_DELIVERY: { label: 'Em entrega', color: 'bg-info-light text-info', icon: Package },
  DELIVERED: {
    label: 'Concluído',
    color: 'bg-surface-tertiary text-text-secondary',
    icon: CheckCircle2,
  },
  CANCELLED: { label: 'Cancelado', color: 'bg-error-light text-error', icon: Clock },
};

export const paymentStatusMap: Record<PaymentStatus, { label: string; color: string }> = {
  PENDING: { label: 'Pendente', color: 'bg-warning-light text-warning' },
  PAID: { label: 'Pago', color: 'bg-success-light text-success' },
  FAILED: { label: 'Falhou', color: 'bg-error-light text-error' },
  REFUNDED: { label: 'Reembolsado', color: 'bg-surface-tertiary text-text-secondary' },
  CANCELLED: { label: 'Cancelado', color: 'bg-error-light text-error' },
  CUSTOMER_REPORTED_PAID: { label: 'Pagamento informado', color: 'bg-info-light text-info' },
};

/**
 * The extra fields are optional so the card remains compatible with the old queue endpoint
 * while the board endpoint is rolled out.
 */
export type OrderCardData = OrderQueueItemDTO &
  Partial<
    Pick<
      OrderBoardItemDTO,
      'itemPreview' | 'promisedFulfillmentMinAt' | 'promisedFulfillmentMaxAt' | 'scheduledFor'
    >
  >;

export interface OrderCardProps {
  order: OrderCardData;
  onClick: () => void;
  selected?: boolean;
  timeZone?: string;
  /** A real status-transition control supplied by the board. */
  footer?: ReactNode;
  /** Menu "⋯" ao lado da ação principal. */
  menu?: ReactNode;
  operationalSla?: OrderOperationalSlaConfigDTO;
}

const CONFIRMED_ALERT_MINUTES = 5;
const READY_PICKUP_ALERT_MINUTES = 15;
const READY_DISPATCH_ALERT_MINUTES = 5;
const PAYMENT_ALERT_MINUTES = 10;

function elapsedMinutesAt(now: number, startedAt: string, fallback = 0) {
  const startedAtMs = new Date(startedAt).getTime();
  if (!Number.isFinite(startedAtMs) || now <= 0) return fallback;
  return Math.max(0, Math.floor((now - startedAtMs) / 60_000));
}

function liveAlert(
  code: OrderOperationalAlertDTO['code'],
  label: string,
  elapsedMinutes: number,
  threshold: number,
): OrderOperationalAlertDTO {
  return {
    code,
    label,
    severity: elapsedMinutes >= threshold * 2 ? 'critical' : 'warning',
  };
}

/**
 * Keeps alerts fresh between board refetches. Store-dependent thresholds are calculated on the
 * server and serialized with the card; the browser only advances the elapsed clock.
 */
export function deriveLiveStageAlerts(order: OrderCardData, now: number) {
  if (order.status === 'DELIVERED' || order.status === 'CANCELLED') return [];

  const stageElapsed = elapsedMinutesAt(now, order.stageStartedAt, order.stageElapsedMinutes ?? 0);
  const orderElapsed = elapsedMinutesAt(now, order.createdAt, order.stageElapsedMinutes ?? 0);
  const alerts: OrderOperationalAlertDTO[] = [];
  const configuredStageThreshold = order.stageAlertThresholdMinutes;

  if (order.paymentStatus === 'CUSTOMER_REPORTED_PAID') {
    alerts.push({
      code: 'PAYMENT_REVIEW_REQUIRED',
      label: 'Cliente informou o pagamento',
      severity: 'warning',
    });
  } else if (
    order.paymentMethod === 'PIX' &&
    order.paymentStatus === 'PENDING' &&
    orderElapsed >= PAYMENT_ALERT_MINUTES
  ) {
    alerts.push(
      liveAlert(
        'PAYMENT_OVERDUE',
        formatSlaAlertLabel('Pix', orderElapsed, PAYMENT_ALERT_MINUTES),
        orderElapsed,
        PAYMENT_ALERT_MINUTES,
      ),
    );
  }

  let operationalAlert: OrderOperationalAlertDTO | null = null;
  switch (order.status) {
    case 'PENDING':
    case 'AWAITING_PAYMENT':
      break;
    case 'CONFIRMED':
      if (stageElapsed >= (configuredStageThreshold ?? CONFIRMED_ALERT_MINUTES)) {
        const threshold = configuredStageThreshold ?? CONFIRMED_ALERT_MINUTES;
        operationalAlert = liveAlert(
          'PREPARATION_OVERDUE',
          formatSlaAlertLabel('Início do preparo', stageElapsed, threshold),
          stageElapsed,
          threshold,
        );
      }
      break;
    case 'READY': {
      const pickup = order.modality !== 'DELIVERY';
      const threshold =
        configuredStageThreshold ??
        (pickup ? READY_PICKUP_ALERT_MINUTES : READY_DISPATCH_ALERT_MINUTES);
      if (stageElapsed >= threshold) {
        operationalAlert = liveAlert(
          pickup ? 'READY_WAITING_PICKUP' : 'READY_WAITING_DISPATCH',
          formatSlaAlertLabel(
            order.modality === 'DINE_IN' ? 'Entrega na mesa' : pickup ? 'Retirada' : 'Despacho',
            stageElapsed,
            threshold,
          ),
          stageElapsed,
          threshold,
        );
      }
      break;
    }
    case 'PREPARING': {
      const threshold = configuredStageThreshold;
      if (threshold !== null && threshold !== undefined && stageElapsed >= threshold) {
        operationalAlert = liveAlert(
          'PREPARATION_OVERDUE',
          formatSlaAlertLabel('Preparo', stageElapsed, threshold),
          stageElapsed,
          threshold,
        );
      } else if (threshold === undefined) {
        operationalAlert =
          order.stageAlerts.find((alert) => alert.code === 'PREPARATION_OVERDUE') ?? null;
      }
      break;
    }
    case 'OUT_FOR_DELIVERY': {
      const threshold = configuredStageThreshold;
      if (threshold !== null && threshold !== undefined && stageElapsed >= threshold) {
        operationalAlert = liveAlert(
          'DELIVERY_OVERDUE',
          formatSlaAlertLabel('Entrega', stageElapsed, threshold),
          stageElapsed,
          threshold,
        );
      } else if (threshold === undefined) {
        operationalAlert =
          order.stageAlerts.find((alert) => alert.code === 'DELIVERY_OVERDUE') ?? null;
      }
      break;
    }
    default:
      break;
  }

  if (operationalAlert) alerts.push(operationalAlert);
  return alerts;
}

function LiveElapsedStageTime({ order }: { order: OrderCardData }) {
  const now = useMinuteClock();
  const effectiveNow =
    now || new Date(order.stageStartedAt).getTime() + (order.stageElapsedMinutes ?? 0) * 60_000;
  const elapsedMinutes = elapsedMinutesAt(
    effectiveNow,
    order.stageStartedAt,
    order.stageElapsedMinutes ?? 0,
  );
  const alerts = deriveLiveStageAlerts(order, effectiveNow);

  const late = alerts.some((alert) => alert.severity === 'critical');

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.8125rem] font-semibold tabular-nums',
        late
          ? 'bg-error-light text-error'
          : alerts.length
            ? 'bg-warning-light text-warning'
            : 'bg-surface-tertiary text-text-secondary',
      )}
    >
      <Clock className="size-3.5 shrink-0" aria-hidden="true" />
      {formatElapsedMinutes(elapsedMinutes)}
    </span>
  );
}

function LivePrimaryAlert({ order }: { order: OrderCardData }) {
  const now = useMinuteClock();
  const effectiveNow =
    now || new Date(order.stageStartedAt).getTime() + (order.stageElapsedMinutes ?? 0) * 60_000;
  const alert = deriveLiveStageAlerts(order, effectiveNow)[0];
  if (!alert) return null;

  return (
    <div
      data-order-live-alert={alert.severity}
      className={`order-card-alert ${
        alert.severity === 'critical'
          ? 'bg-error-light text-error'
          : 'bg-warning-light text-warning'
      } mt-3 flex items-start gap-2 rounded-[0.625rem] px-2.5 py-2 text-[0.8125rem] font-semibold`}
    >
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="line-clamp-2 sm:line-clamp-none">{alert.label}</span>
    </div>
  );
}

function LivePromisedFulfillment({ order, timeZone }: { order: OrderCardData; timeZone?: string }) {
  const now = useMinuteClock();
  const effectiveNow =
    now || new Date(order.stageStartedAt).getTime() + (order.stageElapsedMinutes ?? 0) * 60_000;
  const promised = formatPromisedFulfillment(
    order.promisedFulfillmentMinAt,
    order.promisedFulfillmentMaxAt,
    timeZone,
    effectiveNow,
    order.status !== 'DELIVERED' && order.status !== 'CANCELLED',
  );
  if (!promised) return null;

  return (
    <div className="mt-2 min-w-0">
      <dt className="sr-only">Previsão de conclusão</dt>
      <dd
        data-order-promised-overdue={promised.isOverdue ? 'true' : 'false'}
        className={`flex items-center gap-1.5 ${
          promised.isOverdue ? 'text-error font-semibold' : 'text-text-secondary'
        } order-card-promised`}
      >
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {promised.label}
      </dd>
    </div>
  );
}

const MODALITY_LABEL = { DELIVERY: 'Entrega', DINE_IN: 'Salão', PICKUP: 'Retirada' } as const;

/** Selo de pagamento: diz o que fazer, não só o status. */
function paymentBadge(order: OrderCardData) {
  const method =
    order.paymentMethod === 'PIX' ? 'Pix' : order.paymentMethod === 'CASH' ? 'Dinheiro' : 'Cartão';
  if (order.paymentStatus === 'PAID') {
    const text = `${method} · Pago`;
    return { text, short: text, tone: 'bg-success-light text-success', paid: true };
  }
  if (order.paymentStatus === 'PENDING' && order.paymentMethod !== 'PIX') {
    const action =
      order.modality === 'DELIVERY'
        ? `Cobrar ${formatCurrency(order.total)}`
        : order.modality === 'DINE_IN'
          ? 'Receber na mesa'
          : 'Receber no balcão';
    // Nas colunas estreitas do computador o selo encurta para "A cobrar".
    return {
      text: `${method} · ${action}`,
      short: `${method} · A cobrar`,
      tone: 'bg-warning-light text-warning',
      paid: false,
    };
  }
  const info = paymentStatusMap[order.paymentStatus as PaymentStatus];
  const text = `${method} · ${info.label}`;
  return { text, short: text, tone: info.color, paid: false };
}

export function OrderCard({
  order,
  onClick,
  selected = false,
  timeZone,
  footer,
  menu,
  operationalSla,
}: OrderCardProps) {
  // Quem leva ou entrega o pedido precisa saber quanto cobrar e quanto de troco levar.
  const collection =
    order.status === 'READY' || order.status === 'OUT_FOR_DELIVERY'
      ? getPaymentCollection(order)
      : null;
  const preview = order.itemPreview?.slice(0, 3) ?? [];
  const shownCount = Math.min(preview.length, 2);
  const shown = preview.slice(0, shownCount);
  const remainingItems = Math.max(order.itemCount - shownCount, 0);
  const importantNote = preview.find((item) => item.notes?.trim())?.notes?.trim() ?? null;
  const payment = paymentBadge(order);
  const ModalityIcon =
    order.modality === 'DELIVERY' ? Bike : order.modality === 'DINE_IN' ? Utensils : ShoppingBag;
  const modalityLabel =
    order.modality === 'DINE_IN'
      ? (order.diningTableLabel ?? MODALITY_LABEL.DINE_IN)
      : MODALITY_LABEL[order.modality as keyof typeof MODALITY_LABEL];
  const needsAttention = order.hasOperationalAlert || order.stageAlerts.length > 0;

  return (
    // O cartão inteiro abre o pedido: o botão "Abrir pedido" cobre a área toda e é o
    // controle real para teclado e leitor de tela. Ações ficam acima dele.
    <article
      aria-labelledby={`order-card-title-${order.id}`}
      data-selected={selected ? 'true' : 'false'}
      data-attention={needsAttention ? 'true' : undefined}
      className={cn(
        'order-card-operational bg-surface animate-rise group relative w-full rounded-[0.875rem] border transition-[box-shadow,border-color] duration-150 motion-reduce:transition-none',
        'p-3.5 xl:p-3',
        selected
          ? 'border-brand-600! shadow-[0_0_0_1px_var(--color-brand-600),0_6px_16px_-4px_rgb(28_25_21/0.14)]'
          : 'border-border shadow-card hover:shadow-raised',
      )}
    >
      <button
        id={`order-card-trigger-${order.id}`}
        type="button"
        onClick={onClick}
        aria-expanded={selected}
        aria-controls="order-details-panel"
        aria-label={`Abrir pedido ${order.orderNumber}`}
        className="focus-visible:ring-brand-500 absolute inset-0 rounded-[inherit] focus-visible:ring-2 focus-visible:outline-none"
      />

      <div className="pointer-events-none relative">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3
            id={`order-card-title-${order.id}`}
            className="text-text-primary text-[1.1875rem] leading-none font-bold tabular-nums xl:text-[1.0625rem]"
          >
            {order.modality === 'DINE_IN'
              ? (order.diningTableLabel ?? 'Salão')
              : `#${order.orderNumber}`}
          </h3>
          {order.modality === 'DINE_IN' ? (
            <span className="text-text-secondary text-xs font-semibold">#{order.orderNumber}</span>
          ) : null}
          {order.status === 'PENDING' ? (
            <OrderSlaIndicator
              config={operationalSla}
              statusChangedAt={order.scheduledFor ? order.stageStartedAt : order.statusChangedAt}
              fallbackElapsedMinutes={order.stageElapsedMinutes}
            />
          ) : (
            <LiveElapsedStageTime order={order} />
          )}
          <span className="text-text-primary ml-auto hidden text-[0.9375rem] font-bold xl:inline">
            {formatCurrency(order.total)}
          </span>
          <span className="text-text-secondary order-card-mobile-modality ml-auto inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold xl:hidden">
            <ModalityIcon className="size-4" aria-hidden="true" />
            {modalityLabel}
          </span>
        </div>

        {order.origin === 'POS' || order.scheduledFor ? (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {order.origin === 'POS' ? (
              <span className="bg-mostarda-light rounded-full px-2 py-0.5 text-xs font-semibold text-[#6b4a07]">
                PDV
              </span>
            ) : null}
            {order.scheduledFor ? (
              <span
                className="bg-info-light text-info rounded-full px-2 py-0.5 text-xs font-semibold"
                data-order-scheduled-for={order.scheduledFor}
              >
                Agendado ·{' '}
                {formatScheduledSlotLabel(
                  order.scheduledFor,
                  order.promisedFulfillmentMaxAt ?? null,
                  timeZone ?? 'America/Sao_Paulo',
                )}
              </span>
            ) : null}
          </div>
        ) : null}

        <p className="text-text-primary mt-2 line-clamp-2 min-w-0 text-[0.9375rem] leading-snug font-semibold break-words">
          {order.customerDisplayName}
        </p>

        {shown.length > 0 ? (
          <ul
            className="order-card-items text-text-primary mt-2 space-y-0.5 text-sm"
            aria-label="Prévia dos itens"
          >
            {shown.map((item) => (
              <li key={item.id} className="order-card-item flex min-w-0 items-baseline gap-2">
                <span className="shrink-0 font-bold tabular-nums">{item.quantity}×</span>
                <span className="line-clamp-1">{item.productName}</span>
              </li>
            ))}
            {remainingItems > 0 ? (
              <li className="order-card-more text-text-secondary text-[0.8125rem]">
                + {remainingItems} {remainingItems === 1 ? 'item' : 'itens'}
              </li>
            ) : null}
          </ul>
        ) : (
          <p className="text-text-secondary mt-2 text-sm">
            {order.itemCount} {order.itemCount === 1 ? 'item' : 'itens'}
          </p>
        )}

        {importantNote || order.hasCustomerNotes ? (
          <p className="order-card-note bg-surface-secondary text-text-primary mt-2.5 flex items-start gap-2 rounded-[0.625rem] px-2.5 py-2 text-[0.8125rem]">
            <MessageSquareText className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span className="line-clamp-2">
              <span className="font-semibold sm:hidden">Obs: </span>
              {importantNote ?? 'Este pedido possui observações do cliente.'}
            </span>
          </p>
        ) : null}

        <LivePrimaryAlert order={order} />
        {order.status === 'PENDING' ? (
          <OrderSlaIndicator
            config={operationalSla}
            statusChangedAt={order.scheduledFor ? order.stageStartedAt : order.statusChangedAt}
            fallbackElapsedMinutes={order.stageElapsedMinutes}
            variant="alert"
          />
        ) : null}

        <dl className="order-card-meta mt-3 border-t border-[rgb(28_25_21/0.07)]! pt-3 text-sm dark:border-white/[0.07]!">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
            <div className="order-card-meta-payment min-w-0">
              <dt className="sr-only">Pagamento</dt>
              <dd>
                <span
                  className={cn(
                    'inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.8125rem] leading-tight font-semibold',
                    payment.tone,
                  )}
                >
                  {payment.paid ? (
                    <Check className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Banknote className="size-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {payment.short === payment.text ? (
                    <span className="min-w-0">{payment.text}</span>
                  ) : (
                    <>
                      <span className="min-w-0 xl:hidden">{payment.text}</span>
                      <span className="hidden min-w-0 xl:inline">{payment.short}</span>
                    </>
                  )}
                </span>
              </dd>
            </div>
            <div className="text-text-secondary hidden items-center gap-1.5 text-[0.8125rem] font-semibold xl:inline-flex">
              <dt className="sr-only">Modalidade</dt>
              <dd className="inline-flex items-center gap-1.5">
                <ModalityIcon className="size-4" aria-hidden="true" />
                {modalityLabel}
              </dd>
            </div>
            <div className="order-card-meta-total xl:hidden">
              <dt className="sr-only">Total</dt>
              <dd className="text-text-primary text-[1.0625rem] font-bold">
                {formatCurrency(order.total)}
              </dd>
            </div>
          </div>
          {collection ? (
            <div className="order-card-meta-collection mt-2 min-w-0">
              <dt className="sr-only">Cobrança na entrega</dt>
              <dd className="bg-warning-light text-text-primary flex items-center gap-1.5 rounded-[0.625rem] px-2.5 py-1.5 text-[0.8125rem] font-semibold">
                <Banknote className="text-warning size-4 shrink-0" aria-hidden="true" />
                {formatPaymentCollection(collection)}
              </dd>
            </div>
          ) : null}
          <LivePromisedFulfillment order={order} timeZone={timeZone} />
        </dl>
      </div>

      {footer || menu ? (
        <div className="relative z-10 mt-3 flex items-center gap-2">
          {footer ? <div className="order-card-primary-action min-w-0 flex-1">{footer}</div> : null}
          {menu}
        </div>
      ) : null}
    </article>
  );
}
