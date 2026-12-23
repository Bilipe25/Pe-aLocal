'use client';

import { EmptyOrders } from '@/components/storefront/public-order-history';
import { useOptionalStorefrontClientState } from '@/components/storefront/storefront-client-state-provider';
import { StorefrontOrdersContentLoading } from '@/components/storefront/storefront-tab-loading';
import { usePublicOrderHistoryStore } from '@/stores/public-order-history-store';

/** Aparelho sem pedidos lembrados: aí a parte da conta é a tela toda. */
function useDeviceIsEmpty() {
  const hydrated = useOptionalStorefrontClientState()?.hydrated ?? true;
  const empty = usePublicOrderHistoryStore((state) => state.orders.length === 0);
  return hydrated && empty;
}

export function OrdersAccountLoading() {
  return useDeviceIsEmpty() ? <StorefrontOrdersContentLoading standalone /> : null;
}

export function OrdersAccountEmpty({ storeSlug }: { storeSlug: string }) {
  return useDeviceIsEmpty() ? <EmptyOrders storeSlug={storeSlug} /> : null;
}
