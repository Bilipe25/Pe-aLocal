import { memo, type MouseEvent } from 'react';
import { Ban } from 'lucide-react';

import type { KdsCancelledOrderDTO } from '@/types/kds';

export const KdsCancelledCard = memo(function KdsCancelledCard({
  order,
  onAcknowledge,
}: {
  order: KdsCancelledOrderDTO;
  onAcknowledge: (order: KdsCancelledOrderDTO, event: MouseEvent) => void;
}) {
  const isTable = order.modality === 'DINE_IN';
  return (
    <article
      className="kds-ticket kds-ticket-cancelled"
      aria-labelledby={`kds-cancelled-${order.id}`}
      data-cancelled-order-id={order.id}
    >
      <div className="kds-ticket-content">
        <p className="kds-cancelled-label">
          <Ban aria-hidden="true" />
          {order.lane === 'READY' ? 'Cancelado. Não entregue.' : 'Cancelado. Pare o preparo.'}
        </p>
        <div className="kds-ticket-heading">
          <h3 id={`kds-cancelled-${order.id}`}>
            {isTable ? (order.diningTableLabel ?? 'Salão') : `#${order.orderNumber}`}
          </h3>
          {isTable ? <span className="kds-order-number">Pedido #{order.orderNumber}</span> : null}
        </div>
        <ul
          className="kds-ticket-items"
          aria-label={`Itens do pedido cancelado #${order.orderNumber}`}
        >
          {order.items.map((item) => (
            <li key={item.id} className="kds-ticket-item">
              <span className="kds-item-quantity">{item.quantity}×</span>
              <p className="kds-item-name">{item.productName}</p>
            </li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        className="kds-ticket-action kds-ticket-acknowledge"
        aria-label={`Entendi, pedido #${order.orderNumber} cancelado`}
        onClick={(event) => onAcknowledge(order, event)}
      >
        Entendi
      </button>
    </article>
  );
});
