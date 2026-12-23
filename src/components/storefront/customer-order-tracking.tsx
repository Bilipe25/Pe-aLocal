'use client';

import { CheckCircle2, Clock3, Package, Truck, XCircle, type LucideIcon } from 'lucide-react';
import type { OrderStatus } from '@prisma/client';
import { useEffect, useRef } from 'react';

import {
  ExpiredOrderAccess,
  useExpireCustomerOrderAccess,
} from '@/components/storefront/customer-order-access-boundary';
import {
  OrderReviewCard,
  type OrderReviewSnapshot,
} from '@/components/storefront/order-review-card';
import { OrderTrackingPanel } from '@/components/storefront/order-tracking-panel';
import { storefrontCartHref } from '@/features/storefront/cart-window';
import { Button } from '@/components/ui/button';
import { useCustomerOrderTracking } from '@/hooks/use-customer-order-tracking';
import { useMinuteClock } from '@/hooks/use-minute-clock';
import { shouldShowAcceptanceDelayNotice } from '@/domain/orders/acceptance-delay';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { OrderFinishedActions } from '@/components/storefront/order-finished-actions';
import type { CustomerOrderTrackingStateDTO } from '@/types/order-tracking';
import { OrderPushSubscription } from '@/components/pwa/order-push-subscription';
import type { CartSnapshot } from '@/stores/cart-store';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';
import { useCartStore } from '@/stores/cart-store';
import { completeSentOrder, onOrderChanged, showSentOrder } from '@/features/storefront/order-sent';
import type { OrderWhatsapp } from '@/lib/orders/order-whatsapp';
import { formatCurrency } from '@/lib/utils';
import { formatScheduledSlotLabel } from '@/features/stores/scheduling';

const statusPresentation: Record<
  OrderStatus,
  { label: string; description: string; icon: LucideIcon; className: string }
> = {
  PENDING: {
    label: 'Pedido recebido',
    description: 'A loja recebeu seu pedido e fará a conferência.',
    icon: Clock3,
    className: 'bg-warning-light text-warning',
  },
  AWAITING_PAYMENT: {
    label: 'Aguardando pagamento',
    description: 'Conclua ou informe o pagamento para continuar.',
    icon: Clock3,
    className: 'bg-warning-light text-warning',
  },
  CONFIRMED: {
    label: 'Pedido confirmado',
    description: 'A loja confirmou e vai iniciar o preparo.',
    icon: CheckCircle2,
    className: 'bg-info-light text-info',
  },
  PREPARING: {
    label: 'Em preparo',
    description: 'Seu pedido está sendo preparado.',
    icon: Package,
    className: 'bg-info-light text-info',
  },
  READY: {
    label: 'Pedido pronto',
    description: 'Seu pedido está pronto para a próxima etapa.',
    icon: CheckCircle2,
    className: 'bg-success-light text-success',
  },
  OUT_FOR_DELIVERY: {
    label: 'Saiu para entrega',
    description: 'Seu pedido está a caminho.',
    icon: Truck,
    className: 'bg-info-light text-info',
  },
  DELIVERED: {
    label: 'Pedido concluído',
    description: 'O pedido foi entregue ou retirado.',
    icon: CheckCircle2,
    className: 'bg-success-light text-success',
  },
  CANCELLED: {
    label: 'Pedido cancelado',
    description: 'Este pedido não seguirá para as próximas etapas.',
    icon: XCircle,
    className: 'bg-error-light text-error',
  },
};

// "Entregue ou retirado" soava genérico: cada modalidade diz o que aconteceu.
const deliveredDescription: Record<CustomerOrderTrackingStateDTO['modality'], string> = {
  DELIVERY: 'Seu pedido foi entregue. Bom apetite!',
  PICKUP: 'Você retirou seu pedido. Bom apetite!',
  DINE_IN: 'Seu pedido foi servido. Bom apetite!',
};

function formatTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function dayKey(value: number | string, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(value));
}

/** "14:31" quando é hoje; "8 dez., 19:50" quando é outro dia. */
function formatMoment(value: string, timeZone: string, now: number | null) {
  const time = formatTime(value, timeZone);
  if (now !== null && dayKey(value, timeZone) === dayKey(now, timeZone)) return time;
  const day = new Intl.DateTimeFormat('pt-BR', { timeZone, day: 'numeric', month: 'short' })
    .format(new Date(value))
    .replace(' de ', ' ');
  return `${day}, ${time}`;
}

// Rótulos curtos: com 6 etapas lado a lado no celular, palavras longas quebravam
// no meio ("Confirma/do"). O nome completo da etapa atual aparece no título acima.
function steps(modality: CustomerOrderTrackingStateDTO['modality']) {
  const base: Array<{ status: OrderStatus; label: string }> = [
    { status: 'PENDING', label: 'Recebido' },
    { status: 'CONFIRMED', label: 'Aceito' },
    { status: 'PREPARING', label: 'Preparo' },
    { status: 'READY', label: 'Pronto' },
  ];
  if (modality === 'DELIVERY') base.push({ status: 'OUT_FOR_DELIVERY', label: 'Saiu' });
  base.push({
    status: 'DELIVERED',
    label: modality === 'DELIVERY' ? 'Entregue' : modality === 'PICKUP' ? 'Retirado' : 'Servido',
  });
  return base;
}

export function CustomerOrderTracking({
  publicToken,
  storeSlug,
  channelName,
  timeZone,
  initialState,
  publicVapidKey,
  automaticPayment = false,
  rebuildBaseHref: rebuildBaseHrefOverride,
  storeWhatsapp = null,
  storeName,
  storeId,
  initialReview = null,
  placedAt = null,
  paymentShownAbove = false,
  total = null,
  whatsapp = null,
}: {
  publicToken: string;
  storeSlug: string;
  channelName: string;
  timeZone: string;
  initialState: CustomerOrderTrackingStateDTO;
  publicVapidKey?: string | null;
  automaticPayment?: boolean;
  /** Cardápio para refazer o pedido: na mesa é o do QR Code, não o da entrega. */
  rebuildBaseHref?: string;
  storeWhatsapp?: string | null;
  storeName?: string;
  /** Com a loja informada, o pedido concluído oferece "Pedir de novo". */
  storeId?: string;
  /** Avaliação já feita; ausente mostra as estrelas quando o pedido é concluído. */
  initialReview?: OrderReviewSnapshot | null;
  /** Quando o pedido foi feito. */
  placedAt?: string | null;
  /** O cartão do Pix online está acima: até pagar, ele conta a situação do pedido. */
  paymentShownAbove?: boolean;
  /** Total em centavos, mostrado na confirmação depois do Pix. */
  total?: number | null;
  /** Cópia do pedido para o cliente mandar à loja, oferecida na confirmação. */
  whatsapp?: OrderWhatsapp | null;
}) {
  const storeCartHref = storefrontCartHref(encodeURIComponent(storeSlug));
  const rebuildBaseHref = rebuildBaseHrefOverride ?? `/${encodeURIComponent(storeSlug)}`;
  // Na mesa a sacola é outra página; na loja, a janela por cima do cardápio.
  const rebuildCartHref = rebuildBaseHrefOverride ? `${rebuildBaseHref}/cart` : storeCartHref;
  const expireCustomerOrderAccess = useExpireCustomerOrderAccess();
  const tracking = useCustomerOrderTracking({
    publicToken,
    storeSlug,
    channelName,
    initialState,
    onExpired: expireCustomerOrderAccess,
  });
  const now = useMinuteClock();
  const { navigate } = useNavigationTransition();

  const { refresh } = tracking;
  useEffect(() => onOrderChanged(publicToken, () => void refresh()), [publicToken, refresh]);

  useEffect(() => completeSentOrder(publicToken, whatsapp), [publicToken, whatsapp]);

  // O Pix foi pago (ou informado) com esta tela aberta: é a hora da confirmação. Quem
  // abre um pedido já pago vê só o andamento.
  const currentState = tracking.state;
  const previousPaymentRef = useRef(initialState.paymentStatus);
  useEffect(() => {
    if (!currentState) return;
    const previous = previousPaymentRef.current;
    previousPaymentRef.current = currentState.paymentStatus;
    if (previous !== 'PENDING' || currentState.status === 'CANCELLED') return;
    const kind =
      currentState.paymentStatus === 'PAID' && automaticPayment
        ? 'PAID'
        : currentState.paymentStatus === 'CUSTOMER_REPORTED_PAID'
          ? 'PIX_REPORTED'
          : null;
    if (!kind) return;
    const slot = currentState.estimate?.late ? null : currentState.estimate;
    showSentOrder({
      kind,
      publicToken,
      storeSlug,
      orderPath: `${rebuildBaseHref}/order/${publicToken}`,
      menuPath: rebuildBaseHref,
      orderNumber: currentState.orderNumber,
      storeName,
      modality: currentState.modality,
      when: slot
        ? slot.scheduled
          ? formatScheduledSlotLabel(slot.minAt, slot.maxAt, timeZone)
          : `${formatTime(slot.minAt, timeZone)} – ${formatTime(slot.maxAt, timeZone)}`
        : null,
      scheduled: Boolean(slot?.scheduled),
      total: total !== null ? formatCurrency(total) : null,
      paymentLabel: 'no Pix',
      publicVapidKey,
      whatsapp,
    });
  }, [
    automaticPayment,
    currentState,
    publicToken,
    publicVapidKey,
    rebuildBaseHref,
    storeName,
    storeSlug,
    timeZone,
    total,
    whatsapp,
  ]);

  if (tracking.expired || !tracking.state) {
    return <ExpiredOrderAccess storeSlug={storeSlug} />;
  }

  const state = tracking.state;
  const presentation = statusPresentation[state.status];
  const timeline = steps(state.modality);
  const showAcceptanceDelay = shouldShowAcceptanceDelayNotice(state, now);
  const acceptanceWhatsappUrl = showAcceptanceDelay
    ? storeWhatsappUrl(
        storeWhatsapp,
        `Olá! Fiz o pedido #${String(state.orderNumber).padStart(4, '0')}${storeName ? ` na ${storeName}` : ''} e ele ainda não foi confirmado.`,
      )
    : null;
  // Previsão vencida não some em silêncio: o cliente fica sem hora justo quando
  // está mais ansioso. Vira um aviso de atraso, com o horário que foi prometido.
  const isOpenOrder = state.status !== 'DELIVERED' && state.status !== 'CANCELLED';
  // Antes do aceite quem fala é o aviso "a loja ainda não confirmou".
  const awaitingStore = state.status === 'PENDING' || state.status === 'AWAITING_PAYMENT';
  const estimateLate = Boolean(
    state.estimate &&
    !state.estimate.scheduled &&
    isOpenOrder &&
    !awaitingStore &&
    (state.estimate.late || (now && Date.parse(state.estimate.maxAt) < now)),
  );
  const estimate =
    state.estimate && !estimateLate && !state.estimate.late && isOpenOrder ? state.estimate : null;
  const lateWhatsappUrl =
    estimateLate && !showAcceptanceDelay
      ? storeWhatsappUrl(
          storeWhatsapp,
          `Olá! Fiz o pedido #${String(state.orderNumber).padStart(4, '0')}${storeName ? ` na ${storeName}` : ''} e queria saber se ainda demora.`,
        )
      : null;
  const currentIndex =
    state.status === 'AWAITING_PAYMENT'
      ? 0
      : timeline.findIndex((step) => step.status === state.status);
  const statusDescription =
    state.status === 'AWAITING_PAYMENT' && automaticPayment
      ? 'Conclua o Pix. A confirmação será feita automaticamente.'
      : state.status === 'READY'
        ? state.modality === 'PICKUP'
          ? 'Seu pedido está pronto para retirada.'
          : state.modality === 'DINE_IN'
            ? 'Seu pedido está pronto e já vai para a sua mesa.'
            : 'Seu pedido está pronto e aguarda a saída para entrega.'
        : state.status === 'DELIVERED'
          ? deliveredDescription[state.modality]
          : presentation.description;
  const canRebuildOnlineOrder =
    state.cancellationReasonCode === 'ONLINE_PAYMENT_CREATION_FAILED' ||
    state.cancellationReasonCode === 'PIX_EXPIRED' ||
    state.cancellationReasonCode === 'PROVIDER_CANCELLED' ||
    // Pix recusado pelo provedor também é encerrado com este motivo.
    (automaticPayment && state.cancellationReasonCode === 'PAYMENT_NOT_IDENTIFIED');
  const rebuildOnlineOrder = () => {
    try {
      const serialized = window.sessionStorage.getItem(`online-order-cart:${publicToken}`);
      if (!serialized) throw new Error('cart-backup-unavailable');
      const backup = JSON.parse(serialized) as { storeId: string; snapshot: CartSnapshot };
      const cart = useCartStore.getState();
      cart.setStore(backup.storeId, storeSlug);
      cart.restoreSnapshot(backup.snapshot, useCartStore.getState().revision);
      navigate(rebuildCartHref);
    } catch {
      navigate(rebuildBaseHref);
    }
  };

  const orderLabel = `#${String(state.orderNumber).padStart(4, '0')}${storeName ? ` na ${storeName}` : ''}`;
  const placedAtMoment = placedAt ? formatMoment(placedAt, timeZone, now || null) : null;
  return (
    <OrderTrackingPanel
      state={state}
      description={statusDescription}
      connection={tracking.connection}
      isRefreshing={tracking.isRefreshing}
      error={tracking.error}
      onRefresh={() => void tracking.refresh()}
      steps={timeline.map((step) => step.status)}
      currentIndex={currentIndex}
      estimate={
        estimate && {
          label: estimate.label,
          scheduled: Boolean(estimate.scheduled),
          window: estimate.scheduled
            ? formatScheduledSlotLabel(estimate.minAt, estimate.maxAt, timeZone)
            : `${formatTime(estimate.minAt, timeZone)} – ${formatTime(estimate.maxAt, timeZone)}`,
        }
      }
      placedAtLabel={
        placedAtMoment &&
        (placedAtMoment.includes(',') ? `Feito em ${placedAtMoment}` : `Feito às ${placedAtMoment}`)
      }
      changedAtLabel={formatMoment(state.statusChangedAt, timeZone, now || null)}
      notice={
        showAcceptanceDelay
          ? {
              title: 'A loja ainda não confirmou seu pedido.',
              text: `Normalmente leva poucos minutos. ${
                acceptanceWhatsappUrl
                  ? 'Se preferir, fale com a loja.'
                  : 'Se demorar, entre em contato com a loja.'
              }`,
              action: acceptanceWhatsappUrl
                ? { label: 'Falar com a loja no WhatsApp', href: acceptanceWhatsappUrl }
                : undefined,
            }
          : estimateLate && state.estimate
            ? {
                title: `Está levando mais que o previsto (até ${formatMoment(state.estimate.maxAt, timeZone, now || null)}).`,
                text: lateWhatsappUrl ? undefined : 'A loja ainda está cuidando dele.',
                action: lateWhatsappUrl
                  ? { label: 'Perguntar à loja no WhatsApp', href: lateWhatsappUrl }
                  : undefined,
              }
            : null
      }
      contactUrl={storeWhatsappUrl(storeWhatsapp, `Olá! Sobre o pedido ${orderLabel}.`)}
      push={
        <OrderPushSubscription
          publicToken={publicToken}
          storeSlug={storeSlug}
          publicVapidKey={publicVapidKey}
          status={state.status}
        />
      }
      hideStatus={
        paymentShownAbove &&
        state.status === 'AWAITING_PAYMENT' &&
        state.paymentStatus === 'PENDING'
      }
    >
      {state.status === 'CANCELLED' && canRebuildOnlineOrder ? (
        <Button type="button" className="storefront-primary-action" onClick={rebuildOnlineOrder}>
          Refazer este pedido
        </Button>
      ) : null}
      {state.status === 'DELIVERED' ? (
        <OrderReviewCard
          publicToken={publicToken}
          storeSlug={storeSlug}
          storeName={storeName}
          initialReview={initialReview}
        />
      ) : null}
      {storeId &&
      (state.status === 'DELIVERED' || (state.status === 'CANCELLED' && !canRebuildOnlineOrder)) ? (
        <OrderFinishedActions
          storeId={storeId}
          storeSlug={storeSlug}
          trackingToken={publicToken}
          canRepeat={state.status === 'DELIVERED'}
        />
      ) : null}
    </OrderTrackingPanel>
  );
}
