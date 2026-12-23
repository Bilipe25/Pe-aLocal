'use client';

import { RotateCcw } from 'lucide-react';

import { RepeatOrderCard } from '@/components/storefront/repeat-order-card';
import { useStorefrontNewLook } from '@/components/storefront/storefront-look-context';
import {
  REPEAT_ORDER_BUSY_LABEL,
  REPEAT_ORDER_LABEL,
  useRepeatOrder,
} from '@/components/storefront/use-repeat-order';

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

  const newLook = useStorefrontNewLook();

  const cards = [
    ...(props.shortcuts.usual ? [{ shortcut: props.shortcuts.usual, title: 'Seu de sempre' }] : []),
    ...props.shortcuts.frequent.map((shortcut) => ({ shortcut, title: 'Pedido frequente' })),
  ];

  if (newLook) {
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

  return (
    <section className="my-3 px-4 sm:my-4 sm:px-6" aria-labelledby="consumer-repurchase-title">
      <h2 id="consumer-repurchase-title" className="sr-only">
        Atalhos para pedir novamente
      </h2>
      <div className="flex snap-x snap-mandatory scrollbar-none gap-3 overflow-x-auto pb-2">
        {cards.map(({ shortcut, title }) => (
          <article
            key={shortcut.orderId}
            className="border-border bg-surface w-[min(19rem,calc(100vw-2rem))] shrink-0 snap-start rounded-2xl border p-4"
          >
            <div className="flex items-start gap-3">
              <span className="bg-brand-50 text-brand-700 flex size-10 shrink-0 items-center justify-center rounded-full">
                <RotateCcw className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-display font-bold">{title}</h3>
                <p className="text-text-secondary mt-0.5 text-xs">
                  Você pediu {shortcut.occurrences} vezes
                </p>
                <ul className="mt-2 text-sm leading-5">
                  {shortcut.items.map((item, index) => (
                    <li key={`${shortcut.orderId}-${index}`} className="truncate">
                      <span className="text-text-muted">{item.quantity}×</span> {item.productName}
                    </li>
                  ))}
                  {shortcut.extraItemsCount > 0 && (
                    <li className="text-text-secondary">+{shortcut.extraItemsCount} itens</li>
                  )}
                </ul>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void repeat({ orderId: shortcut.orderId }, shortcut.orderId)}
                  className="text-brand-700 focus-visible:ring-brand-500 mt-3 min-h-11 rounded-md px-1 font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
                >
                  {busyKey === shortcut.orderId ? REPEAT_ORDER_BUSY_LABEL : REPEAT_ORDER_LABEL}
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {dialog}
    </section>
  );
}
