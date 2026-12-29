'use client';

import type { OrderStatus } from '@prisma/client';
import type { LucideIcon } from 'lucide-react';
import {
  Banknote,
  Bike,
  CheckCircle2,
  Clock,
  CreditCard,
  Package,
  QrCode,
  Receipt,
  ShoppingBag,
  TriangleAlert,
  Utensils,
  MessageSquareText,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { getOrderTimeLine, type OrderTimeLine } from '@/domain/orders/order-lateness';
import { getPaymentLine, type PaymentLine } from '@/domain/orders/payment-collection';
import { formatScheduledSlotLabel } from '@/features/stores/scheduling';
import { useMinuteClock } from '@/hooks/use-minute-clock';
import { cn, formatCurrency } from '@/lib/utils';
import type { OrderBoardItemDTO, OrderQueueItemDTO } from '@/types/order-query';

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

/**
 * The extra fields are optional so the card remains compatible with the old queue endpoint
 * while the board endpoint is rolled out.
 */
export type OrderCardData = OrderQueueItemDTO &
  Partial<
    Pick<
      OrderBoardItemDTO,
      | 'change'
      | 'courierName'
      | 'customerNotes'
      | 'itemPreview'
      | 'promisedFulfillmentMinAt'
      | 'promisedFulfillmentMaxAt'
      | 'scheduledFor'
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
}

const PAYMENT_TONE: Record<PaymentLine['tone'], string> = {
  paid: 'text-success',
  review: 'text-info',
  problem: 'text-error',
  neutral: 'text-text-secondary',
};

const TIME_TONE: Record<OrderTimeLine['tone'], string> = {
  late: 'text-error font-semibold',
  waiting: 'text-warning font-semibold',
  courier: 'text-text-secondary',
  neutral: 'text-text-secondary',
};

function LiveTimeLine({ order, timeZone }: { order: OrderCardData; timeZone?: string }) {
  const now = useMinuteClock();
  const line = getOrderTimeLine(
    order,
    now || new Date(order.stageStartedAt).getTime() + (order.stageElapsedMinutes ?? 0) * 60_000,
    timeZone,
  );
  const Icon = line.tone === 'late' ? TriangleAlert : line.tone === 'courier' ? Bike : Clock;
  return (
    <div className="flex min-w-0 items-start gap-2.5" data-order-time={line.tone}>
      <Icon
        className={cn('mt-px size-[1.125rem] shrink-0', TIME_TONE[line.tone])}
        aria-hidden="true"
      />
      <dt className="sr-only">Tempo</dt>
      <dd className={cn('min-w-0', TIME_TONE[line.tone])}>{line.text}</dd>
    </div>
  );
}

function PaymentIcon({ order, line }: { order: OrderCardData; line: PaymentLine }) {
  const Icon =
    line.tone === 'paid'
      ? CheckCircle2
      : order.paymentMethod === 'PIX'
        ? QrCode
        : order.paymentMethod === 'CASH'
          ? Banknote
          : CreditCard;
  return (
    <Icon
      className={cn('mt-px size-[1.125rem] shrink-0', PAYMENT_TONE[line.tone])}
      aria-hidden="true"
    />
  );
}

const MODALITY_LABEL = { DELIVERY: 'Entrega', DINE_IN: 'Salão', PICKUP: 'Retirada' } as const;

const PREVIEW_ITEMS = 3;
const PREVIEW_NOTES = 3;

/** Lista antiga, sem as observações reunidas pelo servidor: usa as da prévia. */
function visibleNotes(order: OrderCardData) {
  if (order.customerNotes) return order.customerNotes;
  const notes = (order.itemPreview ?? []).flatMap((item) => item.notes?.trim() || []);
  return notes.length > 0 || !order.hasCustomerNotes
    ? notes
    : ['Este pedido possui observações do cliente.'];
}

export function OrderCard({
  order,
  onClick,
  selected = false,
  timeZone,
  footer,
  menu,
}: OrderCardProps) {
  const items = order.itemPreview?.slice(0, PREVIEW_ITEMS) ?? [];
  const remainingItems = Math.max(order.itemCount - items.length, 0);
  const notes = visibleNotes(order);
  const payment = getPaymentLine(order);
  const ModalityIcon =
    order.modality === 'DELIVERY' ? Bike : order.modality === 'DINE_IN' ? Utensils : ShoppingBag;
  const modalityLabel =
    order.modality === 'DINE_IN'
      ? (order.diningTableLabel ?? MODALITY_LABEL.DINE_IN)
      : MODALITY_LABEL[order.modality as keyof typeof MODALITY_LABEL];
  const fromPos = order.origin === 'POS';
  return (
    // O cartão inteiro abre o pedido: o botão "Abrir pedido" cobre a área toda e é o
    // controle real para teclado e leitor de tela. Ações ficam acima dele.
    <article
      aria-labelledby={`order-card-title-${order.id}`}
      data-selected={selected ? 'true' : 'false'}
      className={cn(
        'order-card-operational bg-surface animate-rise group @container relative w-full rounded-[0.875rem] border transition-[box-shadow,border-color] duration-150 motion-reduce:transition-none',
        'p-3.5 md:p-3',
        selected
          ? 'border-brand-600! shadow-[0_0_0_1px_var(--color-brand-600),0_6px_16px_-4px_rgb(28_25_21/0.14)]'
          : 'border-border shadow-card hover:shadow-raised',
      )}
    >
      <button
        data-order-trigger={order.id}
        type="button"
        onClick={onClick}
        aria-expanded={selected}
        aria-controls="order-details-panel"
        aria-label={`Abrir pedido ${order.orderNumber}`}
        className="focus-visible:ring-brand-500 absolute inset-0 rounded-[inherit] focus-visible:ring-2 focus-visible:outline-none"
      />

      <div className="pointer-events-none relative">
        {/* Coluna estreita: entrega ou retirada desce para baixo do nome. */}
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2">
          <h3
            id={`order-card-title-${order.id}`}
            className="text-text-primary text-[1.1875rem] leading-tight font-bold tabular-nums md:text-[1.0625rem]"
          >
            #{order.orderNumber}
          </h3>
          <div
            className={cn(
              'col-span-full row-start-3 mt-1.5 flex min-w-0 items-center gap-2',
              fromPos
                ? '@min-[18rem]:col-span-1 @min-[18rem]:col-start-2 @min-[18rem]:row-start-1 @min-[18rem]:mt-0'
                : '@min-[14rem]:col-span-1 @min-[14rem]:col-start-2 @min-[14rem]:row-start-1 @min-[14rem]:mt-0',
            )}
          >
            <span className="text-text-secondary inline-flex min-w-0 items-center gap-1.5 text-sm">
              <ModalityIcon className="size-[1.125rem] shrink-0" aria-hidden="true" />
              <span className="truncate">{modalityLabel}</span>
            </span>
            {fromPos ? (
              <span className="bg-mostarda-light rounded-full px-2 py-0.5 text-xs font-semibold text-[#6b4a07]">
                PDV
              </span>
            ) : null}
          </div>
          <span
            className={cn(
              'text-text-primary col-start-3 row-start-1 text-[1.0625rem] leading-tight font-bold md:text-base',
              order.status === 'CANCELLED' && 'text-text-secondary line-through',
            )}
          >
            {formatCurrency(order.total)}
          </span>
          <p className="text-text-primary col-span-full row-start-2 mt-1.5 line-clamp-2 min-w-0 text-[0.9375rem] leading-snug font-semibold break-words">
            {order.customerDisplayName}
          </p>
        </div>

        {order.scheduledFor ? (
          <p
            className="bg-info-light text-info mt-1.5 w-fit rounded-full px-2 py-0.5 text-xs font-semibold"
            data-order-scheduled-for={order.scheduledFor}
          >
            Agendado ·{' '}
            {formatScheduledSlotLabel(
              order.scheduledFor,
              order.promisedFulfillmentMaxAt ?? null,
              timeZone ?? 'America/Sao_Paulo',
            )}
          </p>
        ) : null}

        {items.length > 0 ? (
          <ul className="text-text-primary mt-2 space-y-0.5 text-sm" aria-label="Prévia dos itens">
            {items.map((item) => (
              <li key={item.id} className="flex min-w-0 items-baseline gap-2">
                <span className="min-w-5 shrink-0 font-bold tabular-nums">{item.quantity}×</span>
                <span className="min-w-0">
                  <span className="line-clamp-2 break-words">{item.productName}</span>
                  {item.options?.length ? (
                    <span className="text-text-secondary line-clamp-3 break-words">
                      + {item.options.join(', ')}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
            {remainingItems > 0 ? (
              <li className="pl-7">
                mais {remainingItems} {remainingItems === 1 ? 'item' : 'itens'}
              </li>
            ) : null}
          </ul>
        ) : (
          <p className="text-text-secondary mt-2 text-sm">
            {order.itemCount} {order.itemCount === 1 ? 'item' : 'itens'}
          </p>
        )}

        {notes.length > 0 ? (
          <div className="bg-surface-secondary text-text-primary mt-2.5 flex items-start gap-2 rounded-[0.625rem] px-2.5 py-2 text-[0.8125rem]">
            <MessageSquareText className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <span className="sr-only">Observação do cliente:</span>
              {notes.slice(0, PREVIEW_NOTES).map((note, index) => (
                <p key={index} className="line-clamp-2 break-words">
                  {note}
                </p>
              ))}
              {notes.length > PREVIEW_NOTES ? (
                <p className="text-text-secondary">
                  mais {notes.length - PREVIEW_NOTES}{' '}
                  {notes.length - PREVIEW_NOTES === 1 ? 'observação' : 'observações'}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        <dl className="mt-2.5 space-y-1.5 border-t border-[rgb(28_25_21/0.1)] pt-2.5 text-sm dark:border-white/[0.1]">
          <div className="flex min-w-0 items-start gap-2.5">
            <PaymentIcon order={order} line={payment} />
            <dt className="sr-only">Pagamento</dt>
            <dd className={cn('min-w-0 flex-1', PAYMENT_TONE[payment.tone])}>{payment.text}</dd>
            {payment.tone === 'review' ? (
              // O toque passa para o botão que cobre o cartão e abre o pedido.
              <dd className="text-brand-700 shrink-0 font-semibold">Conferir</dd>
            ) : null}
          </div>
          <LiveTimeLine order={order} timeZone={timeZone} />
        </dl>
      </div>

      {footer || menu ? (
        <div className="relative z-10 mt-3 flex items-center gap-2">
          {footer ? <div className="min-w-0 flex-1">{footer}</div> : null}
          {menu}
        </div>
      ) : null}
    </article>
  );
}
