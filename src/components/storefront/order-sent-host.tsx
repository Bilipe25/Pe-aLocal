'use client';

import dynamic from 'next/dynamic';
import { useSyncExternalStore } from 'react';

import { readSentOrder, subscribeToSentOrder } from '@/features/storefront/order-sent';

/** Baixe antes de precisar: no checkout e na tela do Pix a confirmação aparece na hora. */
export function preloadOrderSentScreen() {
  return import('@/components/storefront/order-sent-screen');
}

const OrderSentScreen = dynamic(
  () => preloadOrderSentScreen().then((module) => module.OrderSentScreen),
  { ssr: false },
);

/**
 * Mora no layout, que não desmonta entre páginas: a confirmação sobrevive à troca do
 * checkout pelo acompanhamento. Quem só olha o cardápio não baixa a tela.
 */
export function OrderSentHost() {
  const order = useSyncExternalStore(subscribeToSentOrder, readSentOrder, () => null);
  return order ? <OrderSentScreen key={order.publicToken} order={order} /> : null;
}
