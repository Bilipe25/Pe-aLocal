import 'server-only';

import { unstable_cache } from 'next/cache';

import { storefrontDeliveryOffer } from '@/domain/delivery/storefront-offer';
import { toPrepTime } from '@/domain/orders/prep-time';
import type { CartFulfillmentOptions } from '@/features/storefront/cart-fulfillment';
import { formatEstimateRange } from '@/lib/storefront/checkout-change';
import { CACHE_TAGS } from '@/server/cache';
import { getDb } from '@/server/database/client';
import { getPublicDeliveryZones } from '@/server/queries/public-store';

/** Mesma idade máxima das outras leituras públicas da loja. */
const CACHE_SECONDS = 60;

function getFulfillmentStore(storeId: string, storeSlug: string) {
  return unstable_cache(
    () =>
      getDb().store.findUnique({
        where: { id: storeId },
        select: {
          settings: {
            select: {
              deliveryEnabled: true,
              pickupEnabled: true,
              deliveryFeeMode: true,
              deliveryFixedFee: true,
              deliveryBaseFee: true,
              minOrderValue: true,
              estimatedTimeMinMinutes: true,
              estimatedTimeMaxMinutes: true,
              extraPrepMinutes: true,
              extraPrepUntil: true,
              showFullAddressInStoreInfo: true,
            },
          },
          address: {
            select: { street: true, number: true, neighborhood: true, city: true, state: true },
          },
        },
      }),
    ['public-cart-fulfillment-v2', storeId],
    { revalidate: CACHE_SECONDS, tags: [CACHE_TAGS.storeSlug(storeSlug)] },
  )();
}

/** Prazo da loja e o tempo extra gravado; quem usa compara com o relógio. */
export async function getPublicPrepTime(storeId: string, storeSlug: string) {
  return toPrepTime((await getFulfillmentStore(storeId, storeSlug))?.settings);
}

/**
 * O que a loja oferece para o cliente receber o pedido. Consulta própria,
 * para não pesar nas outras telas da loja.
 */
export async function getPublicCartFulfillment(store: {
  id: string;
  slug: string;
  acceptingOrders: boolean;
}): Promise<CartFulfillmentOptions | null> {
  const [data, zones] = await Promise.all([
    getFulfillmentStore(store.id, store.slug),
    getPublicDeliveryZones(store.id),
  ]);
  const settings = data?.settings;
  if (!settings) return null;

  const deliveryFeeMode = settings.deliveryFeeMode ?? 'ZONES';
  const deliveryZones = deliveryFeeMode === 'ZONES' ? zones : [];
  const offer = storefrontDeliveryOffer(settings, deliveryZones);
  if (!offer.deliveryEnabled && !settings.pickupEnabled) return null;

  const address = data.address;
  // A loja escolhe se o endereço completo é público. Sem isso, só bairro e cidade;
  // o completo continua aparecendo no pedido de retirada, como hoje.
  const showFullAddress = Boolean(address && settings.showFullAddressInStoreInfo);

  return {
    deliveryEnabled: offer.deliveryEnabled,
    pickupEnabled: settings.pickupEnabled,
    deliveryFeeMode,
    deliveryZones: offer.deliveryEnabled ? deliveryZones : [],
    minDeliveryFee: offer.minDeliveryFee ?? 0,
    minOrderValue: settings.minOrderValue,
    estimatedTime: store.acceptingOrders
      ? formatEstimateRange(settings.estimatedTimeMinMinutes, settings.estimatedTimeMaxMinutes)
      : null,
    prepTime: toPrepTime(settings),
    pickupAddress: !address
      ? null
      : showFullAddress
        ? `${address.street}, ${address.number} · ${address.neighborhood}`
        : `${address.neighborhood}, ${address.city}`,
    pickupMapHref:
      address && showFullAddress
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            `${address.street}, ${address.number}, ${address.neighborhood}, ${address.city} - ${address.state}`,
          )}`
        : null,
  };
}
