import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { CartView } from '@/components/storefront/cart-view';
import {
  getPublicCartStoreBySlug,
  getPublicDeliveryZones,
  getPublicOffers,
} from '@/server/queries/public-store';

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
  const comboOffersPromise = getPublicOffers(store.id, store.tenantId, store.timeZone).then(
    (offers) => offers.filter((offer) => offer.kind === 'COMBO' || offer.kind === 'FLEXIBLE_COMBO'),
  );

  // Por região, a sacola já mostra a faixa da taxa; nos outros modos ela sai no checkout.
  const zoneFees =
    store.settings?.deliveryEnabled && store.settings.deliveryFeeMode === 'ZONES'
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
      comboOffers={comboOffersPromise}
    />
  );
}
