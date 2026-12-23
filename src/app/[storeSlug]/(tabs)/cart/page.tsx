import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { CartView } from '@/components/storefront/cart-view';
import { offersDependOnModality } from '@/features/storefront/cart-fulfillment';
import { getPublicCartFulfillment } from '@/server/queries/public-cart-fulfillment';
import {
  getPublicCartStoreBySlug,
  getPublicDeliveryZones,
  getPublicOffers,
} from '@/server/queries/public-store';
import { isStorefrontCartFulfillmentEnabled } from '@/server/storefront-new-look';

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

  const fulfillmentOptions = isStorefrontCartFulfillmentEnabled(store.slug)
    ? await getPublicCartFulfillment({
        id: store.id,
        slug: store.slug,
        acceptingOrders: store.availability.acceptingOrders,
      })
    : null;

  // Por região, a sacola já mostra a faixa da taxa; nos outros modos ela sai no checkout.
  const zoneFees =
    !fulfillmentOptions &&
    store.settings?.deliveryEnabled &&
    store.settings.deliveryFeeMode === 'ZONES'
      ? (await getPublicDeliveryZones(store.id)).map((zone) => zone.fee)
      : [];
  const deliveryFeeRange =
    zoneFees.length > 0 ? { min: Math.min(...zoneFees), max: Math.max(...zoneFees) } : null;

  return (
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
      deliveryFeeRange={deliveryFeeRange}
      fulfillmentOptions={
        fulfillmentOptions && {
          ...fulfillmentOptions,
          // Vai como promessa: a sacola abre sem esperar as ofertas.
          offersDependOnModality: offersPromise.then(offersDependOnModality, () => true),
        }
      }
      comboOffers={comboOffersPromise}
    />
  );
}
