'use client';

import {
  CheckCircle2,
  Circle,
  Clock3,
  MessageCircle,
  Package,
  RefreshCw,
  Truck,
  Wifi,
  WifiOff,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { OrderStatus } from '@prisma/client';

import {
  ExpiredOrderAccess,
  useExpireCustomerOrderAccess,
} from '@/components/storefront/customer-order-access-boundary';
import {
  OrderReviewCard,
  type OrderReviewSnapshot,
} from '@/components/storefront/order-review-card';
import { OrderTrackingPanel } from '@/components/storefront/order-tracking-panel';
import {
  useStorefrontCartHref,
  useStorefrontNewLook,
} from '@/components/storefront/storefront-look-context';
import { Button } from '@/components/ui/button';
import {
  useCustomerOrderTracking,
  type CustomerTrackingConnection,
} from '@/hooks/use-customer-order-tracking';
import { useMinuteClock } from '@/hooks/use-minute-clock';
import { shouldShowAcceptanceDelayNotice } from '@/domain/orders/acceptance-delay';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { OrderFinishedActions } from '@/components/storefront/order-finished-actions';
import { cn } from '@/lib/utils';
import type { CustomerOrderTrackingStateDTO } from '@/types/order-tracking';
import { OrderPushSubscription } from '@/components/pwa/order-push-subscription';
import type { CartSnapshot } from '@/stores/cart-store';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';
import { useCartStore } from '@/stores/cart-store';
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

const connectionPresentation: Record<
  CustomerTrackingConnection,
  { label: string; icon: LucideIcon; className: string }
> = {
  connected: { label: 'Atualizações ao vivo', icon: Wifi, className: 'text-success' },
  connecting: { label: 'Conectando…', icon: Wifi, className: 'text-info' },
  degraded: { label: 'Atualização automática', icon: RefreshCw, className: 'text-warning' },
  unavailable: { label: 'Atualização automática', icon: WifiOff, className: 'text-text-secondary' },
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
  /** Quando o pedido foi feito; usado só no visual novo. */
  placedAt?: string | null;
  /** O cartão do Pix online está acima: até pagar, ele conta a situação do pedido. */
  paymentShownAbove?: boolean;
}) {
  const newLook = useStorefrontNewLook();
  const storeCartHref = useStorefrontCartHref(encodeURIComponent(storeSlug));
  const rebuildBaseHref = rebuildBaseHrefOverride ?? `/${encodeURIComponent(storeSlug)}`;
  // Na mesa a sacola é outra página; na loja, a chave decide entre página e janela.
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

  if (tracking.expired || !tracking.state) {
    return <ExpiredOrderAccess storeSlug={storeSlug} />;
  }

  const state = tracking.state;
  const presentation = statusPresentation[state.status];
  const StatusIcon = presentation.icon;
  const connection = connectionPresentation[tracking.connection];
  const ConnectionIcon = connection.icon;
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

  if (newLook) {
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
          (placedAtMoment.includes(',')
            ? `Feito em ${placedAtMoment}`
            : `Feito às ${placedAtMoment}`)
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
        (state.status === 'DELIVERED' ||
          (state.status === 'CANCELLED' && !canRebuildOnlineOrder)) ? (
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

  return (
    <section className="border-tinta/10 bg-papel rounded-2xl border p-4.5 shadow-sm sm:p-5">
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {presentation.label}. {statusDescription}
      </p>
      <div className="flex items-start gap-3.5">
        <div
          className={cn(
            'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-2xs',
            presentation.className,
          )}
        >
          <StatusIcon className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-tinta text-xl font-extrabold tracking-tight">
            {presentation.label}
          </h2>
          <p className="text-text-secondary mt-1 text-xs leading-relaxed sm:text-sm">
            {statusDescription}
          </p>
          {estimate && (
            <div className="bg-brand-50/80 text-brand-700 border-brand-200/50 mt-3 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold shadow-2xs">
              <Clock3 className="text-brand-600 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {estimate.label}:{' '}
                {estimate.scheduled
                  ? formatScheduledSlotLabel(estimate.minAt, estimate.maxAt, timeZone)
                  : `${formatTime(estimate.minAt, timeZone)}–${formatTime(estimate.maxAt, timeZone)}`}
              </span>
            </div>
          )}
          {estimateLate && state.estimate ? (
            <div
              className="bg-warning-light text-tinta border-warning/30 mt-3 rounded-xl border px-3 py-2 text-xs leading-relaxed sm:text-sm"
              data-testid="tracking-late-notice"
            >
              <p className="font-semibold">
                Está levando mais que o previsto (até{' '}
                {formatMoment(state.estimate.maxAt, timeZone, now || null)}).
              </p>
              {lateWhatsappUrl ? (
                <a
                  className="storefront-link mt-0.5 inline-flex min-h-11 items-center font-semibold"
                  href={lateWhatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Perguntar à loja no WhatsApp
                </a>
              ) : (
                <p className="text-text-secondary mt-0.5">A loja ainda está cuidando dele.</p>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {showAcceptanceDelay ? (
        <div
          className="border-warning/30 bg-warning-light mt-4 rounded-xl border px-3.5 py-3 text-sm"
          data-testid="acceptance-delay-notice"
          data-has-whatsapp={acceptanceWhatsappUrl ? 'true' : undefined}
        >
          <p className="text-tinta font-semibold">A loja ainda não confirmou seu pedido.</p>
          <p className="text-text-secondary mt-1">
            Normalmente leva poucos minutos.{' '}
            {acceptanceWhatsappUrl
              ? 'Se preferir, fale com a loja.'
              : 'Se demorar, entre em contato com a loja.'}
          </p>
          {acceptanceWhatsappUrl ? (
            <Button asChild variant="outline" size="sm" className="mt-3 w-full">
              <a href={acceptanceWhatsappUrl} target="_blank" rel="noreferrer">
                <MessageCircle aria-hidden="true" /> Falar com a loja no WhatsApp
              </a>
            </Button>
          ) : null}
        </div>
      ) : null}

      {state.status === 'CANCELLED' ? (
        <div
          className="bg-error-light text-error mt-4 rounded-xl px-3.5 py-3 text-sm font-medium"
          role="status"
        >
          {state.cancellationMessage}
          {canRebuildOnlineOrder ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3 w-full"
              onClick={rebuildOnlineOrder}
            >
              Refazer este pedido
            </Button>
          ) : null}
          {storeId && !canRebuildOnlineOrder ? (
            <OrderFinishedActions
              storeId={storeId}
              storeSlug={storeSlug}
              trackingToken={publicToken}
              canRepeat={false}
            />
          ) : null}
        </div>
      ) : state.status === 'DELIVERED' ? null : (
        // Concluído, a linha do tempo inteira verde não diz nada que o título não diga.
        <ol className="mt-6 flex items-start" aria-label="Etapas do pedido">
          {timeline.map((step, index) => {
            const complete = currentIndex >= 0 && index < currentIndex;
            const current = index === currentIndex;
            return (
              <li
                key={step.status}
                className="relative flex min-w-0 flex-1 flex-col items-center text-center"
              >
                {index > 0 && (
                  <span
                    className={cn(
                      'bg-border absolute top-2.5 right-1/2 h-0.5 w-full',
                      (complete || current) && 'bg-success',
                    )}
                    aria-hidden="true"
                  />
                )}
                <span className="bg-papel relative z-10 px-1">
                  {complete ? (
                    <CheckCircle2
                      className="text-success fill-success/15 h-5 w-5"
                      aria-hidden="true"
                    />
                  ) : current ? (
                    <Circle className="fill-brand-600 text-brand-600 h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Circle className="text-border h-5 w-5" aria-hidden="true" />
                  )}
                </span>
                <span
                  className={cn(
                    'text-text-secondary mt-1.5 w-full min-w-0 px-0.5 text-center text-[11px] leading-tight [overflow-wrap:normal] [word-break:keep-all] sm:text-xs',
                    current && 'text-tinta font-bold',
                  )}
                  aria-current={current ? 'step' : undefined}
                >
                  {step.label}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {state.status === 'DELIVERED' ? (
        <OrderReviewCard
          publicToken={publicToken}
          storeSlug={storeSlug}
          storeName={storeName}
          initialReview={initialReview}
        />
      ) : null}

      {state.status === 'DELIVERED' && storeId ? (
        <OrderFinishedActions
          storeId={storeId}
          storeSlug={storeSlug}
          trackingToken={publicToken}
          canRepeat
        />
      ) : null}

      <OrderPushSubscription
        publicToken={publicToken}
        storeSlug={storeSlug}
        publicVapidKey={publicVapidKey}
        status={state.status}
      />

      {/* Pedido concluído ou cancelado não muda mais: sem "ao vivo" nem "Atualizar". */}
      {state.status === 'DELIVERED' || state.status === 'CANCELLED' ? null : (
        <div className="border-tinta/10 mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-3.5">
          <div className="text-text-secondary text-xs">
            <span
              className={cn('inline-flex items-center gap-1.5 font-semibold', connection.className)}
            >
              <ConnectionIcon className="h-3.5 w-3.5" aria-hidden="true" /> {connection.label}
            </span>
            <span className="text-text-muted mt-0.5 block text-[11px]">
              Última mudança: {formatMoment(state.statusChangedAt, timeZone, now || null)}
            </span>
          </div>
          {/* Com a conexão ao vivo, atualizar à mão não traz nada novo. */}
          {tracking.connection === 'connected' ? null : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void tracking.refresh()}
              disabled={tracking.isRefreshing}
              className="h-8 gap-1.5 px-3 text-xs font-semibold"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', tracking.isRefreshing && 'animate-spin')}
                aria-hidden="true"
              />
              {tracking.isRefreshing ? 'Atualizando…' : 'Atualizar'}
            </Button>
          )}
        </div>
      )}
      {tracking.error && (
        <p
          className="bg-warning-light text-warning mt-3 rounded-lg px-3 py-2 text-sm"
          role="status"
        >
          {tracking.error}
        </p>
      )}
    </section>
  );
}
