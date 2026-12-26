import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { CartView } from '@/components/storefront/cart-view';
import { StorefrontLiveRefresh } from '@/components/storefront/storefront-live-refresh';
import {
  offersDependOnModality,
  withCurrentPrepTime,
} from '@/features/storefront/cart-fulfillment';
import { getPublicCartFulfillment } from '@/server/queries/public-cart-fulfillment';
import { getPublicCartStoreBySlug, getPublicOffers } from '@/server/queries/public-store';
import { getStorefrontStamp } from '@/server/queries/storefront-stamp';

export const metadata: Metadata = {
  title: 'Sua sacola',
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nocache: true,
  },
};

export default async function CartPage({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await params;
  const store = await getPublicCartStoreBySlug(storeSlug);
  if (!store) notFound();
  if (store.slug !== storeSlug) redirect(`/${store.slug}/cart`);
  const offersPromise = getPublicOffers(store.id, store.tenantId, store.timeZone);
  const comboOffersPromise = offersPromise.then((offers) =>
    offers.filter((offer) => offer.kind === 'COMBO' || offer.kind === 'FLEXIBLE_COMBO'),
  );

  const [fulfillmentOptions, stamp] = await Promise.all([
    getPublicCartFulfillment({
      id: store.id,
      slug: store.slug,
      acceptingOrders: store.availability.acceptingOrders,
    }),
    getStorefrontStamp(store),
  ]);

  return (
    <>
      <StorefrontLiveRefresh storeSlug={store.slug} stamp={stamp} />
      <CartView
        storeId={store.id}
        storeSlug={store.slug}
        storeName={store.name}
        logoImageUrl={store.customization.assets.logo?.url ?? store.logoUrl}
        logoImageAssetId={store.customization.assets.logo?.id ?? null}
        acceptingOrders={store.availability.acceptingOrders}
        unavailableReason={store.availability.reason}
        scheduling={store.scheduling}
        deliveryEnabled={Boolean(store.settings?.deliveryEnabled)}
        pickupEnabled={Boolean(store.settings?.pickupEnabled)}
        fulfillmentOptions={
          fulfillmentOptions && {
            ...withCurrentPrepTime(fulfillmentOptions, new Date()),
            // Vai como promessa: a sacola abre sem esperar as ofertas.
            offersDependOnModality: offersPromise.then(offersDependOnModality, () => true),
          }
        }
        comboOffers={comboOffersPromise}
      />
    </>
  );
}
