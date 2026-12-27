'use client';

import { ChevronRight } from 'lucide-react';

import { formatCurrency } from '@/lib/utils';
import type { OrderBoardItemDTO } from '@/types/order-query';

const STAGE: Partial<Record<OrderBoardItemDTO['status'], string>> = {
  PENDING: 'Novo',
  CONFIRMED: 'Aceito',
  PREPARING: 'Em preparo',
  READY: 'Pronto',
};

/** O que falta neste pedido, numa palavra. */
export function staleOrderStage(
  order: Pick<OrderBoardItemDTO, 'status' | 'paymentStatus' | 'stageLabel'>,
) {
  if (order.paymentStatus === 'CUSTOMER_REPORTED_PAID') return 'Pix para conferir';
  if (order.status === 'OUT_FOR_DELIVERY') {
    return order.paymentStatus === 'PAID' ? 'Saiu para entrega' : 'Falta receber';
  }
  return STAGE[order.status] ?? order.stageLabel;
}

export function staleOrderAge(
  order: Pick<OrderBoardItemDTO, 'createdAt' | 'scheduledFor'>,
  now: number,
) {
  const since = new Date(order.scheduledFor ?? order.createdAt).getTime();
  const days = Math.max(1, Math.floor((now - since) / 86_400_000));
  return `${days} ${days === 1 ? 'dia' : 'dias'}`;
}

/** Linhas dos pedidos antigos: na página deles e no resultado da busca do quadro. */
export function StaleOrderList({
  orders,
  now,
  selectedOrderId,
  label,
  onSelect,
}: {
  orders: OrderBoardItemDTO[];
  now: number;
  selectedOrderId: string | null;
  label: string;
  onSelect: (orderId: string) => void;
}) {
  return (
    <ul
      aria-label={label}
      className="border-border bg-surface divide-border divide-y overflow-hidden rounded-[0.875rem] border"
    >
      {orders.map((order) => (
        <li key={order.id}>
          <button
            type="button"
            data-order-trigger={order.id}
            data-selected={selectedOrderId === order.id || undefined}
            onClick={() => onSelect(order.id)}
            className="hover:bg-surface-secondary data-selected:bg-brand-50 focus-visible:ring-brand-500 flex min-h-[4.25rem] w-full items-center gap-3 px-4 py-3 text-left focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
          >
            <span className="min-w-0 flex-1">
              <span className="text-text-primary block truncate text-base font-bold">
                #{order.orderNumber} · {order.customerDisplayName}
              </span>
              <span className="text-text-secondary block text-sm">
                {staleOrderStage(order)} · {staleOrderAge(order, now)}
              </span>
            </span>
            <strong className="text-text-primary shrink-0 text-base font-bold">
              {formatCurrency(order.total)}
            </strong>
            <ChevronRight className="text-text-primary size-5 shrink-0" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}
