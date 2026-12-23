'use client';

import type { OrderStatus } from '@prisma/client';
import { Check, MessageCircle, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import type { CustomerTrackingConnection } from '@/hooks/use-customer-order-tracking';
import type { CustomerOrderTrackingStateDTO } from '@/types/order-tracking';

type Modality = CustomerOrderTrackingStateDTO['modality'];

const connectionLabels: Record<CustomerTrackingConnection, string> = {
  connected: 'Ao vivo · atualiza sozinho',
  connecting: 'Conectando…',
  degraded: 'Atualiza sozinho',
  unavailable: 'Atualiza sozinho',
};

/** Título grande: o que está acontecendo agora, com as palavras do cliente. */
function trackingHeadline(status: OrderStatus, modality: Modality) {
  switch (status) {
    case 'PENDING':
      return 'A loja recebeu seu pedido';
    case 'AWAITING_PAYMENT':
      return 'Falta só o pagamento';
    case 'CONFIRMED':
      return 'A loja aceitou seu pedido';
    case 'PREPARING':
      return 'Seu pedido está em preparo';
    case 'READY':
      return modality === 'PICKUP' ? 'Pronto para retirar' : 'Seu pedido está pronto';
    case 'OUT_FOR_DELIVERY':
      return 'Seu pedido saiu para entrega';
    case 'DELIVERED':
      return modality === 'DELIVERY'
        ? 'Pedido entregue'
        : modality === 'PICKUP'
          ? 'Pedido retirado'
          : 'Pedido servido';
    case 'CANCELLED':
      return 'Pedido cancelado';
  }
}

function stepLabel(status: OrderStatus, modality: Modality) {
  const labels: Partial<Record<OrderStatus, string>> = {
    PENDING: 'Recebido',
    CONFIRMED: 'Aceito pela loja',
    PREPARING: 'Em preparo',
    READY: modality === 'PICKUP' ? 'Pronto para retirar' : 'Pronto',
    OUT_FOR_DELIVERY: 'Saiu para entrega',
    DELIVERED:
      modality === 'DELIVERY' ? 'Entregue' : modality === 'PICKUP' ? 'Retirado' : 'Servido',
  };
  return labels[status];
}

/** Aparência do acompanhamento no visual novo; as regras ficam em CustomerOrderTracking. */
export function OrderTrackingPanel({
  state,
  description,
  connection,
  isRefreshing,
  error,
  onRefresh,
  steps,
  currentIndex,
  estimate,
  placedAtLabel,
  changedAtLabel,
  notice,
  contactUrl,
  push,
  children,
  hideStatus,
}: {
  state: CustomerOrderTrackingStateDTO;
  description: string;
  connection: CustomerTrackingConnection;
  isRefreshing: boolean;
  error: string | null;
  onRefresh: () => void;
  steps: OrderStatus[];
  currentIndex: number;
  estimate: { label: string; window: string; scheduled: boolean } | null;
  placedAtLabel: string | null;
  changedAtLabel: string;
  /** Aviso de atraso, com o contato da loja quando houver. */
  notice: { title: string; text?: string; action?: { label: string; href: string } } | null;
  contactUrl: string | null;
  push: ReactNode;
  /** Próximos passos do pedido terminado. */
  children?: ReactNode;
  /** O Pix pendente está logo acima e já conta a situação do pedido. */
  hideStatus: boolean;
}) {
  const finished = state.status === 'DELIVERED' || state.status === 'CANCELLED';
  const headline = trackingHeadline(state.status, state.modality);
  const cancelled = state.status === 'CANCELLED';
  const offline = connection === 'degraded' || connection === 'unavailable';

  return (
    <section className="storefront-order-panel" aria-label="Acompanhamento do pedido">
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {headline}. {cancelled ? state.cancellationMessage : description}
      </p>

      {!hideStatus && (
        <div className={`storefront-order-hero ${cancelled ? 'is-cancelled' : ''}`}>
          {!finished && (
            <div className="storefront-order-live">
              <span className={connection === 'connected' ? 'is-live' : undefined}>
                {connectionLabels[connection]}
              </span>
              {offline && (
                <button type="button" onClick={onRefresh} disabled={isRefreshing}>
                  <RefreshCw
                    className={isRefreshing ? 'animate-spin' : undefined}
                    aria-hidden="true"
                  />
                  {isRefreshing ? 'Atualizando…' : 'Atualizar'}
                </button>
              )}
            </div>
          )}
          <h2>{headline}</h2>
          {finished && <p>{cancelled ? state.cancellationMessage : description}</p>}
          {(estimate || placedAtLabel) && (
            <div className="storefront-order-times">
              {estimate && (
                <p>
                  <span>{estimate.label}</span>
                  <strong className={estimate.scheduled ? 'is-scheduled' : undefined}>
                    {estimate.window}
                  </strong>
                </p>
              )}
              {placedAtLabel && <span>{placedAtLabel}</span>}
            </div>
          )}
        </div>
      )}

      {notice && (
        <div className="storefront-order-notice">
          <p>
            <strong>{notice.title}</strong>
          </p>
          {notice.text && <p>{notice.text}</p>}
          {notice.action && (
            <a href={notice.action.href} target="_blank" rel="noreferrer">
              <MessageCircle aria-hidden="true" />
              {notice.action.label}
            </a>
          )}
        </div>
      )}

      {error && (
        <p className="storefront-order-notice" role="status">
          {error}
        </p>
      )}

      {children}

      {contactUrl && !notice?.action && (
        <Button asChild variant="outline" className="storefront-order-contact">
          <a href={contactUrl} target="_blank" rel="noreferrer">
            <MessageCircle aria-hidden="true" />
            WhatsApp da loja
          </a>
        </Button>
      )}

      {push}

      {!finished && !hideStatus && (
        <ol
          className="storefront-tracking-card storefront-order-steps"
          aria-label="Etapas do pedido"
        >
          {steps.map((status, index) => {
            const reached = index <= currentIndex;
            const current = index === currentIndex;
            const stage = reached ? 'is-reached' : index === currentIndex + 1 ? 'is-next' : '';
            return (
              <li key={status} className={stage} aria-current={current ? 'step' : undefined}>
                <span className="storefront-order-step-mark" aria-hidden="true">
                  {reached && <Check />}
                </span>
                <div>
                  <p>{stepLabel(status, state.modality)}</p>
                  {current && <p className="storefront-order-step-detail">{description}</p>}
                </div>
                {current && <time dateTime={state.statusChangedAt}>{changedAtLabel}</time>}
                {!current && reached && <span className="sr-only">concluído</span>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
