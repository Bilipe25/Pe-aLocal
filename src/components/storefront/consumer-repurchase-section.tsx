'use client';

import { RepeatOrderCard } from '@/components/storefront/repeat-order-card';
import { useRepeatOrder } from '@/components/storefront/use-repeat-order';

interface Shortcut {
  orderId: string;
  orderNumber: number;
  occurrences: number;
  items: Array<{ productName: string; quantity: number }>;
  extraItemsCount: number;
}

export function ConsumerRepurchaseSection(props: {
  storeId: string;
  storeSlug: string;
  shortcuts: { usual: Shortcut | null; frequent: Shortcut[] };
}) {
  const { repeat, busyKey, dialog } = useRepeatOrder({
    storeId: props.storeId,
    storeSlug: props.storeSlug,
  });

  const cards = [
    ...(props.shortcuts.usual ? [{ shortcut: props.shortcuts.usual, title: 'Seu de sempre' }] : []),
    ...props.shortcuts.frequent.map((shortcut) => ({ shortcut, title: 'Pedido frequente' })),
  ];

  return (
    <section className="storefront-repeat-section" aria-labelledby="consumer-repurchase-title">
      <h2 id="consumer-repurchase-title">Peça de novo</h2>
      <div className="storefront-repeat-track">
        {cards.map(({ shortcut, title }) => (
          <RepeatOrderCard
            key={shortcut.orderId}
            orderNumber={shortcut.orderNumber}
            items={shortcut.items}
            extraItemsCount={shortcut.extraItemsCount}
            detail={`${title} · ${shortcut.occurrences} vezes`}
            busy={busyKey === shortcut.orderId}
            disabled={busyKey !== null}
            onRepeat={() => void repeat({ orderId: shortcut.orderId }, shortcut.orderId)}
          />
        ))}
      </div>
      {dialog}
    </section>
  );
}
