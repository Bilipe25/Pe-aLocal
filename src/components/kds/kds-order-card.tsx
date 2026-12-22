'use client';

import { memo, type MouseEvent } from 'react';
import {
  AlertTriangle,
  Bike,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Loader2,
  MapPin,
  ShoppingBag,
  Undo2,
} from 'lucide-react';

import { useKdsClockValue } from '@/components/kds/kds-clock';
import { getKdsOrderUrgency, getKdsUrgencyLabel } from '@/domain/orders/kds';
import { formatScheduledSlotLabel } from '@/features/stores/scheduling';
import { cn } from '@/lib/utils';
import type { KdsOrderDTO } from '@/types/kds';
import { KdsStageTimer } from './kds-stage-timer';

function itemOptions(order: KdsOrderDTO['items'][number]) {
  // O nome do grupo aparece uma vez, mesmo com várias escolhas dentro dele.
  const groups = new Map<string, string[]>();
  for (const option of order.options) {
    const key = option.groupName ?? '';
    groups.set(key, [...(groups.get(key) ?? []), option.name]);
  }
  return [...groups]
    .map(([group, names]) => (group ? `${group}: ${names.join(', ')}` : names.join(', ')))
    .join(' · ');
}

function comboLabel(name: string) {
  return /^combo\b/i.test(name) ? name : `Combo: ${name}`;
}

function readyLabel(order: KdsOrderDTO) {
  if (order.modality === 'DINE_IN')
    return 'Pronto para servir. Conclua na Central após o pagamento';
  return order.modality === 'DELIVERY' ? 'Pronto para sair' : 'Pronto para retirada';
}

export const KdsOrderCard = memo(function KdsOrderCard({
  order,
  timeZone,
  pending,
  undoUntil,
  onAdvance,
  onUndo,
}: {
  order: KdsOrderDTO;
  timeZone: string;
  pending: boolean;
  /** Até quando a última mudança, feita nesta tela, pode ser desfeita. */
  undoUntil: number | null;
  onAdvance: (order: KdsOrderDTO, event: MouseEvent) => void;
  onUndo: (order: KdsOrderDTO, event: MouseEvent) => void;
}) {
  const urgency = useKdsClockValue((nowMs) => getKdsOrderUrgency(order, nowMs));
  const canUndo = useKdsClockValue((nowMs) => undoUntil !== null && nowMs < undoUntil);
  const scheduledLabel = useKdsClockValue((nowMs) =>
    order.scheduledFor
      ? formatScheduledSlotLabel(
          order.scheduledFor,
          order.scheduledUntil,
          timeZone,
          new Date(nowMs),
        )
      : null,
  );
  const urgencyLabel = getKdsUrgencyLabel(order, urgency);
  const empty = order.items.length === 0;
  const actionable = !empty && order.status !== 'READY';
  const actionLabel = order.status === 'CONFIRMED' ? 'Iniciar preparo' : 'Marcar como pronto';
  const ModeIcon =
    order.modality === 'DELIVERY' ? Bike : order.modality === 'DINE_IN' ? MapPin : ShoppingBag;
  const serviceLabel =
    order.modality === 'DELIVERY'
      ? 'Entrega'
      : order.modality === 'DINE_IN'
        ? (order.diningTableLabel ?? 'Salão')
        : order.origin === 'POS'
          ? 'Balcão'
          : 'Retirada';

  return (
    <article
      className={cn(
        'kds-ticket',
        urgency === 'WARNING' && 'kds-ticket-warning',
        urgency === 'CRITICAL' && 'kds-ticket-critical',
      )}
      aria-labelledby={`kds-order-${order.id}`}
      data-order-id={order.id}
      data-order-status={order.status}
      data-urgency={urgency}
    >
      <div className="kds-ticket-content">
        <div className="kds-ticket-meta">
          <span className="kds-service-mode">
            <ModeIcon aria-hidden="true" />
            {order.modality === 'DINE_IN' ? `Mesa · Pedido #${order.orderNumber}` : serviceLabel}
          </span>
          {urgencyLabel ? (
            <span className="kds-urgency-label">
              {urgency === 'CRITICAL' ? (
                <AlertTriangle aria-hidden="true" />
              ) : (
                <Clock3 aria-hidden="true" />
              )}
              {urgencyLabel}
            </span>
          ) : null}
        </div>

        <div className="kds-ticket-heading">
          <h3 id={`kds-order-${order.id}`}>
            {order.modality === 'DINE_IN' ? serviceLabel : `#${order.orderNumber}`}
          </h3>
          <KdsStageTimer order={order} />
        </div>

        {scheduledLabel ? (
          <p className="kds-scheduled" data-order-scheduled-for={order.scheduledFor}>
            <CalendarClock aria-hidden="true" />
            <span>Agendado para {scheduledLabel}</span>
          </p>
        ) : null}

        <ul className="kds-ticket-items" aria-label={`Itens do pedido #${order.orderNumber}`}>
          {order.items.map((item) => {
            const options = itemOptions(item);
            return (
              <li key={item.id} className="kds-ticket-item">
                <span className="kds-item-quantity">{item.quantity}×</span>
                <div className="kds-item-copy">
                  <p className="kds-item-name">{item.productName}</p>
                  {item.offerGroup ? (
                    <p className="kds-item-options">{comboLabel(item.offerGroup.name)}</p>
                  ) : null}
                  {options ? <p className="kds-item-options">{options}</p> : null}
                  {item.notes ? (
                    <p className="kds-item-note">
                      <AlertTriangle aria-hidden="true" />
                      {item.notes}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>

        {order.notes ? (
          <p className="kds-order-note">
            <span>
              <strong>Recado do pedido:</strong> {order.notes}
            </span>
          </p>
        ) : null}
      </div>

      {canUndo ? (
        <button
          type="button"
          className="kds-ticket-undo"
          disabled={pending}
          aria-label={`Desfazer a última mudança do pedido #${order.orderNumber}`}
          onClick={(event) => onUndo(order, event)}
        >
          <Undo2 aria-hidden="true" />
          Desfazer
        </button>
      ) : null}

      {actionable ? (
        <button
          type="button"
          className="kds-ticket-action"
          disabled={pending}
          aria-busy={pending}
          aria-label={`${actionLabel} do pedido #${order.orderNumber}`}
          onClick={(event) => onAdvance(order, event)}
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {pending ? 'Atualizando…' : actionLabel}
        </button>
      ) : (
        <div className="kds-ready-footer" data-empty={empty || undefined}>
          {empty ? <AlertTriangle aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
          {empty ? 'Pedido sem itens. Confira na Central' : readyLabel(order)}
        </div>
      )}
    </article>
  );
});
