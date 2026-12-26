import 'server-only';

import { prepTimeStamp } from '@/domain/orders/prep-time';
import { getStoreStockEffect } from '@/server/queries/out-of-stock';
import { getPublicPrepTime } from '@/server/queries/public-cart-fulfillment';

/**
 * Carimbo do que muda no meio do expediente: adicionais em falta e tempo extra.
 * A página aberta compara com o dela e só recarrega quando ele muda.
 */
export async function getStorefrontStamp(
  store: { id: string; tenantId: string; slug: string },
  now = new Date(),
) {
  const [stock, prep] = await Promise.all([
    getStoreStockEffect(store.id, store.tenantId, now),
    getPublicPrepTime(store.id, store.slug),
  ]);
  return stock.stamp + prepTimeStamp(prep, now);
}
