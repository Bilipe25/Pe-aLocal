'use client';

import { Clock3, PackageCheck, XCircle } from 'lucide-react';
import Link from 'next/link';

import { OrderHistoryCard } from '@/components/storefront/order-history-card';
import {
  REPEAT_ORDER_BUSY_LABEL,
  REPEAT_ORDER_LABEL,
  useRepeatOrder,
} from '@/components/storefront/use-repeat-order';
import { formatCurrency } from '@/lib/utils';

type Order = {
  id: string;
  orderNumber: number;
  status: string;
  paymentStatus: string;
  modality: string;
  total: number;
  createdAt: string;
  trackingToken: string | null;
  items: Array<{ productName: string; quantity: number }>;
  _count: { items: number };
};

const activeStatusLabel: Record<string, string> = {
  PENDING: 'Aguardando confirmação',
  CONFIRMED: 'Confirmado',
  PREPARING: 'Em preparo',
  READY: 'Pronto',
  OUT_FOR_DELIVERY: 'Saiu para entrega',
};

function statusBadge(order: Order, active: boolean) {
  if (active) {
    return {
      label: activeStatusLabel[order.status] ?? 'Em andamento',
      icon: Clock3,
      tone: 'bg-info-light text-info',
    };
  }
  if (order.status === 'CANCELLED') {
    return { label: 'Cancelado', icon: XCircle, tone: 'bg-error-light text-error' };
  }
  return { label: 'Entregue', icon: PackageCheck, tone: 'bg-success-light text-success' };
}

function modalityLabel(modality: string) {
  if (modality === 'DELIVERY') return 'Entrega';
  if (modality === 'DINE_IN') return 'Mesa';
  return 'Retirada';
}

export function ConsumerOrderHistory({
  storeId,
  storeSlug,
  linked,
  customerName,
  active,
  previous,
  hasMore,
  page,
}: {
  storeId: string;
  storeSlug: string;
  linked: boolean;
  customerName: string | null;
  active: Order[];
  previous: Order[];
  hasMore: boolean;
  page: number;
}) {
  const { repeat, busyKey, dialog } = useRepeatOrder({ storeId, storeSlug });

  const orderList = (orders: Order[], activeList: boolean) => (
    <ul className="storefront-order-cards">
      {orders.map((order) => {
        const cancelled = order.status === 'CANCELLED';
        const hiddenItems = order._count.items - order.items.length;
        const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(
          new Date(order.createdAt),
        );
        return (
          <OrderHistoryCard
            key={order.id}
            orderNumber={order.orderNumber}
            tone={activeList ? 'active' : cancelled ? 'cancelled' : 'done'}
            status={statusBadge(order, activeList).label}
            total={formatCurrency(order.total)}
            summary={[
              ...order.items.map((item) => `${item.quantity}× ${item.productName}`),
              ...(hiddenItems > 0
                ? [`mais ${hiddenItems} ${hiddenItems === 1 ? 'item' : 'itens'}`]
                : []),
            ].join(', ')}
            meta={`${date} · ${modalityLabel(order.modality)}`}
          >
            {order.trackingToken ? (
              <Link
                href={`/${storeSlug}/order/${order.trackingToken}`}
                className={activeList ? 'storefront-primary-action' : undefined}
                aria-label={`${activeList ? 'Acompanhar' : 'Detalhes do'} pedido ${order.orderNumber}`}
              >
                {activeList ? 'Acompanhar' : 'Detalhes'}
              </Link>
            ) : null}
            {!activeList ? (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => void repeat({ orderId: order.id }, order.id)}
                aria-label={`${REPEAT_ORDER_LABEL}: pedido ${order.orderNumber}`}
              >
                {busyKey === order.id ? REPEAT_ORDER_BUSY_LABEL : REPEAT_ORDER_LABEL}
              </button>
            ) : null}
          </OrderHistoryCard>
        );
      })}
    </ul>
  );

  return (
    <section aria-labelledby="consumer-orders-title" className="storefront-consumer-orders">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 id="consumer-orders-title" className="text-xl font-bold">
            Olá{customerName ? `, ${customerName.split(' ')[0]}` : ''}
          </h2>
          <p className="text-text-secondary text-sm">Seus pedidos nesta loja.</p>
        </div>
        <Link
          href={`/${storeSlug}/account`}
          className="text-brand-700 min-h-11 px-2 py-3 text-sm font-semibold underline underline-offset-4"
        >
          Minha conta
        </Link>
      </div>
      {!linked ? (
        <div className="border-border bg-surface-tertiary mt-6 rounded-xl border p-4">
          <h3 className="font-bold">Você ainda não tem pedidos nesta conta</h3>
          <p className="text-text-secondary mt-1 text-sm">
            Os próximos pedidos que você fizer com a conta aberta ficam guardados aqui. Para guardar
            um pedido feito antes, abra o pedido entregue abaixo e toque em “Guardar meus pedidos”.
          </p>
        </div>
      ) : null}
      {active.length ? (
        <div className="mt-6">
          <h3 className="font-bold">Em andamento</h3>
          {orderList(active, true)}
        </div>
      ) : null}
      {linked ? (
        <div className="mt-7">
          <h3 className="font-bold">Pedidos anteriores</h3>
          {previous.length ? (
            orderList(previous, false)
          ) : (
            <p className="text-text-secondary mt-3 text-sm">Nenhum pedido anterior nesta loja.</p>
          )}
        </div>
      ) : null}
      <div className="mt-4 flex justify-between">
        {page > 1 ? (
          <Link
            className="min-h-11 py-3 text-sm font-semibold underline"
            href={`/${storeSlug}/orders?page=${page - 1}`}
          >
            Mais recentes
          </Link>
        ) : (
          <span />
        )}
        {hasMore ? (
          <Link
            className="min-h-11 py-3 text-sm font-semibold underline"
            href={`/${storeSlug}/orders?page=${page + 1}`}
          >
            Mais antigos
          </Link>
        ) : null}
      </div>
      {dialog}
    </section>
  );
}
