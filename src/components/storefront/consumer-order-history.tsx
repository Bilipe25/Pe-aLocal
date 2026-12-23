'use client';

import Link from 'next/link';

import { CompactOrderCard } from '@/components/storefront/order-history-card';
import { OrdersAccountEmpty } from '@/components/storefront/orders-account-status';
import {
  REPEAT_ORDER_BUSY_LABEL,
  REPEAT_ORDER_LABEL,
  useRepeatOrder,
} from '@/components/storefront/use-repeat-order';
import { usePublicOrderHistoryStore } from '@/stores/public-order-history-store';
import type { CustomerOrderSummaryDTO } from '@/types/order-tracking';

type Order = CustomerOrderSummaryDTO & {
  id: string;
  createdAt?: string;
  trackingToken: string | null;
};

/** Pedidos da conta que ainda não estão na lista do aparelho, mostrada acima. */
export function ConsumerOrderHistory({
  storeId,
  storeSlug,
  timeZone,
  linked,
  customerName,
  active: accountActive,
  previous: accountPrevious,
  hasMore,
  page,
}: {
  storeId: string;
  storeSlug: string;
  timeZone: string;
  linked: boolean;
  customerName: string | null;
  active: Order[];
  previous: Order[];
  hasMore: boolean;
  page: number;
}) {
  const { repeat, busyKey, dialog } = useRepeatOrder({ storeId, storeSlug });
  const deviceOrders = usePublicOrderHistoryStore((state) => state.orders);
  const notOnDevice = (order: Order) =>
    !deviceOrders.some((record) => record.trackingToken === order.trackingToken);
  const active = accountActive.filter(notOnDevice);
  const previous = accountPrevious.filter(notOnDevice);

  const orderList = (orders: Order[], activeList: boolean) => (
    <ul className="storefront-order-cards">
      {orders.map((order) => {
        const href = order.trackingToken ? `/${storeSlug}/order/${order.trackingToken}` : null;
        return (
          <CompactOrderCard
            key={order.id}
            order={order}
            createdAt={order.createdAt ?? order.updatedAt}
            timeZone={timeZone}
            showStatus={activeList}
            open={href ? { href } : null}
            action={
              activeList ? (
                href && (
                  <Link
                    href={href}
                    className="storefront-order-pill"
                    aria-label={`Acompanhar pedido ${order.orderNumber}`}
                  >
                    {order.status === 'AWAITING_PAYMENT' ? 'Pagar' : 'Acompanhar'}
                  </Link>
                )
              ) : (
                <button
                  type="button"
                  className="storefront-order-pill"
                  disabled={busyKey !== null}
                  onClick={() => void repeat({ orderId: order.id }, order.id)}
                  aria-label={`${REPEAT_ORDER_LABEL}: pedido ${order.orderNumber}`}
                >
                  {busyKey === order.id ? REPEAT_ORDER_BUSY_LABEL : REPEAT_ORDER_LABEL}
                </button>
              )
            }
          />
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
          {active.length + previous.length > 0 ? (
            <p className="text-text-secondary text-sm">Pedidos guardados na sua conta.</p>
          ) : null}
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
            um pedido feito antes, abra o pedido entregue na lista e toque em “Guardar meus
            pedidos”.
          </p>
        </div>
      ) : null}
      {active.length ? (
        <div className="mt-6">
          <h3 className="font-bold">Em andamento</h3>
          {orderList(active, true)}
        </div>
      ) : null}
      {previous.length ? (
        <div className="mt-7">
          <h3 className="font-bold">Pedidos anteriores</h3>
          {orderList(previous, false)}
        </div>
      ) : null}
      {linked && active.length + previous.length === 0 ? (
        <OrdersAccountEmpty storeSlug={storeSlug} />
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
