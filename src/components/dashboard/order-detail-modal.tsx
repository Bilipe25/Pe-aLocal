'use client';

import { summarizeAdjustments } from '@/lib/checkout/adjustment-summary';
import * as Dialog from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Banknote,
  Bike,
  Clock3,
  CreditCard,
  MapPin,
  MessageCircle,
  MoreVertical,
  Phone,
  Printer,
  QrCode,
  X,
} from 'lucide-react';

import { CustomerStaffNotes } from '@/components/shared/customer-staff-notes';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getOrderTimeLine, type OrderTimeLine } from '@/domain/orders/order-lateness';
import { useStops } from '@/features/deliveries/components/courier-office';
import {
  OrderPrintMenuItems,
  PaperWidthMenuItem,
} from '@/features/printing/order-print-menu-items';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useMinuteClock } from '@/hooks/use-minute-clock';
import { useOrderDetails } from '@/hooks/use-orders';
import { formatPhone, normalizePhone } from '@/lib/brazil';
import { orderQueryKeys } from '@/lib/query/keys/orders';
import { formatScheduledSlotLabel } from '@/features/stores/scheduling';
import { cn, formatCurrency } from '@/lib/utils';
import type { OrderDetailsDTO } from '@/types/order-query';
import { OrderCourierRow } from './order-courier-row';
import { OrderProgress } from './order-progress';
import {
  OrderFooterActions,
  OrderPaymentActions,
  useOrderActions,
  type OrderActions,
} from './status-actions';
import { InternalOrderNotes } from './internal-order-notes';

interface OrderDetailModalProps {
  orderId: string | null;
  storeId: string;
  authorizationScope: string;
  timeZone: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOrderChanged?: (orderId: string) => void;
}

/** "às 09:44" hoje; com a data quando o pedido é de outro dia. */
function receivedAt(value: string, timeZone: string) {
  const date = new Date(value);
  const day = new Intl.DateTimeFormat('pt-BR', { timeZone, day: '2-digit', month: '2-digit' });
  const hour = new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' });
  const today = day.format(date) === day.format(new Date());
  return `${today ? '' : `em ${day.format(date)} `}às ${hour.format(date)}`;
}

export function formatDeliveryAddressForOperations(delivery: OrderDetailsDTO['delivery']) {
  const legacyAddress = delivery.address?.trim();
  if (legacyAddress) return legacyAddress;

  const streetLine = [delivery.street?.trim(), delivery.number?.trim()].filter(Boolean).join(', ');
  const region = delivery.neighborhood?.trim() || delivery.zoneName?.trim();
  const cityState = [delivery.city?.trim(), delivery.state?.trim()].filter(Boolean).join(' - ');
  const postalCode = delivery.postalCode?.trim();
  const segments = [streetLine, region, cityState, postalCode].filter(Boolean);
  return segments.length ? segments.join(' · ') : null;
}

function DetailsSkeleton({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="flex min-h-96 flex-col"
      role="status"
      aria-label="Carregando detalhes do pedido"
    >
      <div className="border-border flex items-start justify-between gap-4 border-b p-4">
        <div>
          <Dialog.Title className="sr-only">Carregando pedido</Dialog.Title>
          <Dialog.Description className="sr-only">
            Aguarde os detalhes do pedido.
          </Dialog.Description>
          <div className="bg-surface-tertiary h-6 w-40 animate-pulse rounded" />
          <div className="bg-surface-tertiary mt-2 h-4 w-56 animate-pulse rounded" />
        </div>
        <Button variant="ghost" size="icon" aria-label="Fechar detalhes" onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="grid flex-1 gap-4 p-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="bg-surface-tertiary h-28 animate-pulse rounded-xl" />
        ))}
      </div>
    </div>
  );
}

const CARD = 'border-border bg-surface rounded-2xl border p-4';
const CARD_TITLE = 'text-text-primary text-[0.9375rem] font-bold';

const TIME_STRIP: Record<OrderTimeLine['tone'], string> = {
  late: 'bg-error-light text-error',
  waiting: 'bg-brand-100 text-brand-700',
  courier: 'bg-surface text-text-primary',
  neutral: 'bg-surface text-text-primary',
};

/** A mesma linha de tempo do cartão, com o prazo ou a etapa ao lado. */
function OrderTimeStrip({ order, timeZone }: { order: OrderDetailsDTO; timeZone: string }) {
  const clock = useMinuteClock();
  const { stageStartedAt, elapsedMinutes, stageLabel } = order.operational;
  const now = clock || new Date(stageStartedAt).getTime() + elapsedMinutes * 60_000;
  const line = getOrderTimeLine(
    { ...order, stageStartedAt, courierName: order.courier?.name.trim().split(/\s+/)[0] },
    now,
    timeZone,
  );
  const waiting = order.status === 'PENDING' && line.tone !== 'late';
  const deadline =
    waiting && order.promisedFulfillmentMaxAt
      ? `até ${new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date(order.promisedFulfillmentMaxAt))}`
      : null;
  const finished = order.status === 'DELIVERED' || order.status === 'CANCELLED';
  const Icon = line.tone === 'late' ? AlertTriangle : line.tone === 'courier' ? Bike : Clock3;
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-xl px-3.5 py-3 text-[0.9375rem] font-semibold',
        TIME_STRIP[waiting ? 'waiting' : line.tone],
      )}
      data-order-time={line.tone}
    >
      <p className="flex min-w-0 flex-1 items-center gap-2.5">
        <Icon className="size-5 shrink-0" aria-hidden="true" />
        {line.text}
      </p>
      {deadline || !finished ? <p className="shrink-0">{deadline ?? stageLabel}</p> : null}
    </div>
  );
}

function OrderItemsCard({ order }: { order: OrderDetailsDTO }) {
  const { totals } = order;
  const discounts =
    totals.adjustments.length > 0
      ? summarizeAdjustments(totals.adjustments)
      : totals.discount > 0
        ? [{ key: 'discount', label: 'Desconto', amount: totals.discount }]
        : [];
  return (
    <section className={CARD} aria-labelledby={`items-heading-${order.id}`}>
      <h3 id={`items-heading-${order.id}`} className={CARD_TITLE}>
        Itens
      </h3>
      {order.customerNotes ? (
        <div className="bg-mostarda-light mt-3 rounded-xl px-3 py-2.5 text-[#6b4a07]">
          <p className="text-xs font-semibold">Observação do cliente</p>
          <p className="mt-0.5 text-sm font-medium break-words whitespace-pre-wrap">
            {order.customerNotes}
          </p>
        </div>
      ) : null}
      <ul className="mt-3 space-y-3 text-[0.9375rem]">
        {order.items.map((item) => (
          <li key={item.id}>
            {item.offerGroup ? (
              <p className="text-text-secondary text-xs font-semibold">
                Combo: {item.offerGroup.name}
              </p>
            ) : null}
            <div className="text-text-primary flex justify-between gap-3">
              <span className="min-w-0 font-semibold break-words">
                {item.quantity}× {item.productName}
              </span>
              <span className="shrink-0">{formatCurrency(item.itemTotal)}</span>
            </div>
            {item.options.map((option) => (
              <p key={option.id} className="text-text-secondary text-sm break-words">
                + {option.name}
              </p>
            ))}
            {item.notes ? (
              <p className="mt-0.5 text-sm font-medium break-words whitespace-pre-wrap text-[#6b4a07]">
                Obs: {item.notes}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <dl className="border-border mt-4 space-y-2 border-t pt-3 text-sm">
        <div className="text-text-secondary flex justify-between gap-3">
          <dt>Subtotal</dt>
          <dd className="text-text-primary">{formatCurrency(totals.subtotal)}</dd>
        </div>
        {order.modality === 'DELIVERY' || totals.deliveryFee > 0 ? (
          <div className="text-text-secondary flex justify-between gap-3">
            <dt>Entrega</dt>
            <dd className="text-text-primary">
              {totals.deliveryFee > 0 ? formatCurrency(totals.deliveryFee) : 'Grátis'}
            </dd>
          </div>
        ) : null}
        {discounts.map((discount) => (
          <div key={discount.key} className="text-success flex justify-between gap-3">
            <dt className="min-w-0 break-words">{discount.label}</dt>
            <dd className="shrink-0">−{formatCurrency(discount.amount)}</dd>
          </div>
        ))}
        <div className="text-text-primary flex justify-between gap-3 text-[1.0625rem] font-bold">
          <dt>Total</dt>
          <dd>{formatCurrency(totals.total)}</dd>
        </div>
      </dl>
    </section>
  );
}

const PAYMENT_STATE: Record<OrderDetailsDTO['payment']['status'], { label: string; tone: string }> =
  {
    PENDING: { label: 'A receber', tone: 'text-text-secondary' },
    CUSTOMER_REPORTED_PAID: { label: 'Para conferir', tone: 'text-info font-semibold' },
    PAID: { label: 'Pago', tone: 'text-success font-semibold' },
    FAILED: { label: 'Não identificado', tone: 'text-error font-semibold' },
    CANCELLED: { label: 'Cancelado', tone: 'text-text-secondary' },
    REFUNDED: { label: 'Devolvido', tone: 'text-text-secondary' },
  };

const COLLECT_AT = { DELIVERY: 'na entrega', PICKUP: 'no balcão', DINE_IN: 'na mesa' } as const;

function paymentDetail(order: OrderDetailsDTO, timeZone: string) {
  const { payment } = order;
  switch (payment.status) {
    case 'PAID':
      return payment.paidAt ? `Recebido ${receivedAt(payment.paidAt, timeZone)}` : 'Recebido';
    case 'CUSTOMER_REPORTED_PAID':
      return `Cliente avisou que pagou${payment.reportedAt ? ` ${receivedAt(payment.reportedAt, timeZone)}` : ''}`;
    case 'FAILED':
      return 'O pagamento não foi encontrado';
    case 'REFUNDED':
      return payment.refundAmount
        ? `${formatCurrency(payment.refundAmount)} de volta para o cliente`
        : 'O valor voltou para o cliente';
    case 'CANCELLED':
      return 'Não há nada a receber';
    case 'PENDING':
      break;
  }
  if (payment.method === 'PIX') return 'Esperando o cliente pagar';
  if (payment.method !== 'CASH') return `Receber ${COLLECT_AT[order.modality]}`;
  if (payment.change) {
    return `Cliente paga com ${formatCurrency(order.totals.total + payment.change)}`;
  }
  return order.modality === 'DINE_IN' ? 'Receber na mesa' : 'Sem troco';
}

function OrderPaymentCard({
  order,
  actions,
  timeZone,
}: {
  order: OrderDetailsDTO;
  actions: OrderActions;
  timeZone: string;
}) {
  const { payment } = order;
  const state = PAYMENT_STATE[payment.status];
  const Icon =
    payment.method === 'PIX' ? QrCode : payment.method === 'CASH' ? Banknote : CreditCard;
  return (
    <section className={CARD} aria-labelledby={`payment-heading-${order.id}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={`payment-heading-${order.id}`} className={CARD_TITLE}>
          Pagamento
        </h3>
        <p className={cn('text-sm', state.tone)}>{state.label}</p>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <span className="bg-mostarda-light flex size-10 shrink-0 items-center justify-center rounded-[0.625rem] text-[#6b4a07]">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 text-[0.9375rem]">
          <p className="text-text-primary font-semibold">
            {payment.method === 'PIX' ? 'Pix' : payment.method === 'CASH' ? 'Dinheiro' : 'Cartão'}
          </p>
          <p className="text-text-secondary text-sm">{paymentDetail(order, timeZone)}</p>
        </div>
      </div>
      {payment.change ? (
        <p className="bg-mostarda-light mt-3 flex justify-between gap-3 rounded-xl px-3.5 py-3 text-[0.9375rem] font-bold text-[#6b4a07]">
          <span>{order.modality === 'DELIVERY' ? 'Levar de troco' : 'Troco'}</span>
          <span>{formatCurrency(payment.change)}</span>
        </p>
      ) : null}
      <OrderPaymentActions order={order} actions={actions} />
    </section>
  );
}

const CONTACT_BUTTON = 'h-11 min-w-fit flex-1 px-3';

function OrderCustomerCard({ order, storeId }: { order: OrderDetailsDTO; storeId: string }) {
  const { customer } = order;
  const phone = customer.phone ? normalizePhone(customer.phone) : null;
  const address = formatDeliveryAddressForOperations(order.delivery);
  const place =
    order.modality === 'DELIVERY'
      ? (address ?? 'Endereço protegido')
      : order.modality === 'DINE_IN'
        ? (order.diningTable.label ?? 'Mesa não identificada')
        : 'Retira no balcão';
  return (
    <section className={CARD} aria-labelledby={`customer-heading-${order.id}`}>
      <h3 id={`customer-heading-${order.id}`} className={CARD_TITLE}>
        {order.modality === 'DINE_IN' ? 'Mesa e cliente' : 'Cliente'}
      </h3>
      <div className="mt-2.5 text-[0.9375rem]">
        <p className="text-text-primary font-semibold break-words">{customer.name}</p>
        {order.modality !== 'DINE_IN' ? (
          <p className="text-text-secondary text-sm">
            {customer.phone && phone ? formatPhone(customer.phone) : 'Contato protegido'}
          </p>
        ) : null}
        <p className="text-text-primary mt-2 break-words">{place}</p>
        <CustomerStaffNotes profile={customer.profile} className="mt-2" />
      </div>
      {phone || (order.modality === 'DELIVERY' && address) ? (
        <div className="mt-3 flex flex-wrap gap-2" data-order-print-hide>
          {phone ? (
            <>
              <Button asChild variant="outline" className={CONTACT_BUTTON}>
                <a
                  href={`https://wa.me/${phone}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Conversar com ${customer.name} no WhatsApp`}
                >
                  <MessageCircle aria-hidden="true" /> WhatsApp
                </a>
              </Button>
              <Button asChild variant="outline" className={CONTACT_BUTTON}>
                <a href={`tel:+${phone}`} aria-label={`Ligar para ${customer.name}`}>
                  <Phone aria-hidden="true" /> Ligar
                </a>
              </Button>
            </>
          ) : null}
          {order.modality === 'DELIVERY' && address ? (
            <Button asChild variant="outline" className={CONTACT_BUTTON}>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Abrir endereço do pedido ${order.orderNumber} no mapa`}
              >
                <MapPin aria-hidden="true" /> Mapa
              </a>
            </Button>
          ) : null}
        </div>
      ) : null}
      <OrderCourierRow order={order} storeId={storeId} />
    </section>
  );
}

const MODALITY = { DELIVERY: 'Entrega', PICKUP: 'Retirada', DINE_IN: 'Salão' } as const;

function OrderDetails({
  order,
  storeId,
  authorizationScope,
  timeZone,
  onClose,
  onOrderChanged,
}: {
  order: OrderDetailsDTO;
  storeId: string;
  authorizationScope: string;
  timeZone: string;
  onClose: () => void;
  onOrderChanged?: (orderId: string) => void;
}) {
  const queryClient = useQueryClient();
  const actions = useOrderActions({ order, storeId, onOrderChanged, onDone: onClose });
  const courierRecorded = Boolean(
    useStops(storeId, order.status === 'OUT_FOR_DELIVERY').data?.find(
      (stop) => stop.orderId === order.id,
    )?.dueAt,
  );

  return (
    <>
      <style>{`@media print {
        body * { visibility: hidden !important; }
        [data-order-print-root], [data-order-print-root] * { visibility: visible !important; }
        [data-order-print-root] { position: absolute !important; inset: 0 !important; width: 100% !important; max-height: none !important; overflow: visible !important; border: 0 !important; box-shadow: none !important; }
        [data-order-print-scroll] { overflow: visible !important; }
        [data-order-print-hide] { display: none !important; }
      }`}</style>
      <header className="order-detail-header border-border bg-surface sticky top-0 z-10 flex shrink-0 items-center gap-1 border-b px-2 py-2.5 sm:px-3 xl:pl-4 print:static">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Voltar para a lista de pedidos"
          onClick={onClose}
          data-order-print-hide
          className="size-11 shrink-0 xl:hidden"
        >
          <ArrowLeft className="size-5!" aria-hidden="true" />
        </Button>
        <div className="min-w-0 flex-1">
          <Dialog.Title className="text-text-primary flex items-center gap-2 text-lg leading-6 font-bold">
            Pedido #{order.orderNumber}
            {order.origin === 'POS' ? (
              <span className="bg-mostarda-light rounded-full px-2 text-xs leading-5 font-semibold text-[#6b4a07]">
                PDV
              </span>
            ) : null}
          </Dialog.Title>
          <Dialog.Description className="text-text-secondary text-sm leading-5">
            {MODALITY[order.modality]} · recebido {receivedAt(order.createdAt, timeZone)}
            {order.createdBy ? ` · por ${order.createdBy.name}` : ''}
          </Dialog.Description>
        </div>
        <div className="flex shrink-0 items-center" data-order-print-hide>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label={`Imprimir pedido ${order.orderNumber}`}
                title="Imprimir comanda"
              >
                <Printer className="size-5!" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-60">
              <OrderPrintMenuItems
                orderId={order.id}
                modality={order.modality}
                onPrinted={() =>
                  void queryClient.invalidateQueries({
                    queryKey: orderQueryKeys.details(storeId, authorizationScope, order.id),
                  })
                }
              />
              <DropdownMenuSeparator />
              <PaperWidthMenuItem />
            </DropdownMenuContent>
          </DropdownMenu>
          {actions.canCancelFromMenu ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  aria-label={`Mais ações do pedido ${order.orderNumber}`}
                  disabled={actions.loading}
                >
                  <MoreVertical className="size-5!" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                <DropdownMenuItem
                  onSelect={actions.openCancel}
                  className="text-error focus:text-error min-h-11 gap-2"
                >
                  <Ban className="size-4" aria-hidden="true" />
                  {actions.refundOnline ? 'Devolver o Pix e cancelar' : 'Cancelar pedido'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Fechar pedido ${order.orderNumber}`}
            onClick={onClose}
            className="size-11 max-xl:hidden"
          >
            <X className="size-5!" aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div
        className="order-detail-scroll bg-surface-secondary flex-1 space-y-3 overflow-y-auto p-3 sm:p-4 print:overflow-visible"
        data-order-print-scroll
      >
        <OrderTimeStrip order={order} timeZone={timeZone} />
        {order.scheduledFor ? (
          <p className="bg-info-light text-info rounded-xl px-3.5 py-2.5 text-sm font-semibold">
            Agendado ·{' '}
            {formatScheduledSlotLabel(order.scheduledFor, order.promisedFulfillmentMaxAt, timeZone)}
          </p>
        ) : null}
        <OrderItemsCard order={order} />
        <OrderPaymentCard order={order} actions={actions} timeZone={timeZone} />
        <OrderCustomerCard order={order} storeId={storeId} />
        <div className="border-border bg-surface divide-border divide-y rounded-2xl border">
          <OrderProgress
            order={order}
            storeId={storeId}
            authorizationScope={authorizationScope}
            timeZone={timeZone}
          />
          <InternalOrderNotes
            order={order}
            storeId={storeId}
            authorizationScope={authorizationScope}
            timeZone={timeZone}
            onOrderChanged={onOrderChanged}
          />
        </div>
        {order.review ? (
          <section aria-label="Avaliação do cliente" className={CARD}>
            <p className="text-text-primary text-sm font-semibold">
              Avaliação do cliente ·{' '}
              <span className="text-amber-600" aria-label={`${order.review.rating} de 5 estrelas`}>
                {'★'.repeat(order.review.rating)}
                <span className="text-text-muted">{'★'.repeat(5 - order.review.rating)}</span>
              </span>
            </p>
            {order.review.comment ? (
              <p className="text-text-secondary mt-1 text-sm break-words">
                “{order.review.comment}”
              </p>
            ) : null}
          </section>
        ) : null}
      </div>

      <OrderFooterActions order={order} actions={actions} courierRecorded={courierRecorded} />
      {actions.dialogs}
    </>
  );
}

export function OrderDetailModal({
  orderId,
  storeId,
  authorizationScope,
  timeZone,
  open,
  onOpenChange,
  onOrderChanged,
}: OrderDetailModalProps) {
  const detailsQuery = useOrderDetails(storeId, authorizationScope, orderId);
  // No computador o pedido abre num painel ao lado e o quadro continua à vista e clicável.
  const sidePanel = useMediaQuery('(min-width: 80rem)');

  if (!orderId) return null;

  const content = detailsQuery.isLoading ? (
    <DetailsSkeleton onClose={() => onOpenChange(false)} />
  ) : detailsQuery.error || !detailsQuery.data ? (
    <div className="p-5">
      <Dialog.Title className="text-text-primary text-lg font-semibold">
        Detalhes do pedido
      </Dialog.Title>
      <Dialog.Description className="text-text-secondary mt-1 text-sm">
        Não foi possível carregar este pedido.
      </Dialog.Description>
      <p className="text-error text-sm">Não foi possível carregar os detalhes atualizados.</p>
      <div className="mt-4 flex gap-2">
        <Button variant="outline" onClick={() => detailsQuery.refetch()}>
          Tentar novamente
        </Button>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>
          Fechar
        </Button>
      </div>
    </div>
  ) : (
    <OrderDetails
      order={detailsQuery.data}
      storeId={storeId}
      authorizationScope={authorizationScope}
      timeZone={timeZone}
      onClose={() => onOpenChange(false)}
      onOrderChanged={onOrderChanged}
    />
  );

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange} modal={!sidePanel}>
      <Dialog.Portal>
        {sidePanel ? null : <Dialog.Overlay className="order-details-overlay fixed inset-0 z-40" />}
        <Dialog.Content
          onInteractOutside={(event) => {
            // O aviso de pedido novo troca o pedido aberto; não é um toque fora.
            const onNewOrder = (event.target as Element | null)?.closest?.('.new-order-card');
            if (sidePanel || onNewOrder) event.preventDefault();
          }}
          id="order-details-panel"
          className="order-details-drawer bg-surface fixed z-50 flex flex-col overflow-hidden focus:outline-none print:static print:max-h-none print:overflow-visible print:shadow-none"
          data-order-print-root
        >
          {content}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
