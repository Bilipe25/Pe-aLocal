'use client';

import { RepeatOrderCard } from '@/components/storefront/repeat-order-card';
import { useRepeatOrder } from '@/components/storefront/use-repeat-order';
import { formatCurrency } from '@/lib/utils';
import type { PublicRecentOrderDto } from '@/types/storefront';

interface RecentOrdersSectionProps {
  storeId: string;
  storeSlug: string;
  orders: PublicRecentOrderDto[];
}

export function RecentOrdersSection({ storeId, storeSlug, orders }: RecentOrdersSectionProps) {
  const { repeat, busyKey, dialog } = useRepeatOrder({ storeId, storeSlug });

  if (!orders || orders.length === 0) {
    return null;
  }

  return (
    <section className="storefront-repeat-section" aria-labelledby="recent-orders-title">
      <h2 id="recent-orders-title">Peça de novo</h2>
      <div className="storefront-repeat-track">
        {orders.map((order) => (
          <RepeatOrderCard
            key={order.id}
            orderNumber={order.orderNumber}
            items={order.items}
            detail={formatCurrency(order.totalCents)}
            thumbnails={order.thumbnails}
            busy={busyKey === order.id}
            disabled={busyKey !== null}
            onRepeat={() => void repeat({ orderId: order.id }, order.id)}
          />
        ))}
      </div>
      {dialog}
    </section>
  );
}
