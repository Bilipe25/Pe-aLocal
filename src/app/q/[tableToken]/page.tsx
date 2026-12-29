import { menuBatch } from '@/server/queries/public-banners';
import { Utensils } from 'lucide-react';
import type { Metadata } from 'next';

import { CatalogView } from '@/components/storefront/catalog-view';
import { DiningVisitNotice } from '@/components/storefront/dining-visit-notice';
import { DineInUnavailable } from '@/components/storefront/dine-in-unavailable';
import { NetworkStatus } from '@/components/storefront/network-status';
import { StoreClosedBanner } from '@/components/storefront/store-closed-banner';
import { StorefrontHero } from '@/components/storefront/storefront-hero';
import { StorefrontLiveRefresh } from '@/components/storefront/storefront-live-refresh';
import { currentPrepRange, formatPrepRange, toPrepTime } from '@/domain/orders/prep-time';
import { getPublicCatalog, getPublicOffers } from '@/server/queries/public-store';
import { getStorefrontStamp } from '@/server/queries/storefront-stamp';
import { getDineInStorefrontContext } from '@/server/services/dine-in-storefront.service';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tableToken: string }>;
}): Promise<Metadata> {
  const { tableToken } = await params;
  const context = await getDineInStorefrontContext(tableToken);
  if (context.state === 'READY') {
    return { title: `${context.table.label} · ${context.store.name}` };
  }
  if (context.state === 'INVALID') return { title: 'QR Code inválido' };
  return {
    title: context.store ? `Mesa indisponível · ${context.store.name}` : 'Mesa indisponível',
  };
}

export default async function DineInMenuPage({
  params,
}: {
  params: Promise<{ tableToken: string }>;
}) {
  const { tableToken } = await params;
  const context = await getDineInStorefrontContext(tableToken);
  if (context.state !== 'READY') {
    return <DineInUnavailable state={context.state} storeName={context.store?.name} />;
  }
  const { store, table, cartScopeId } = context;
  const [categories, offers, stamp] = await Promise.all([
    getPublicCatalog(store.id, store.tenantId, store.customization.categoryImages, store.timeZone),
    getPublicOffers(store.id, store.tenantId, store.timeZone),
    getStorefrontStamp(store),
  ]);
  const initialMenu = await menuBatch(store, categories, offers, true);
  const config = store.customization.config;

  return (
    <>
      <NetworkStatus />
      <StorefrontLiveRefresh storeSlug={store.slug} stamp={stamp} />
      <div className="dine-in-context-banner" role="status">
        <Utensils aria-hidden="true" />
        <span>
          Você está na <strong>{table.label}</strong>
        </span>
      </div>
      <DiningVisitNotice cartScopeId={cartScopeId} tableToken={tableToken} storeSlug={store.slug} />
      {!store.availability.acceptingOrders ? (
        <StoreClosedBanner availability={store.availability} />
      ) : null}
      <StorefrontHero
        name={store.name}
        description={store.description}
        availability={store.availability}
        estimatedTime={
          store.settings
            ? `Pronto em ${formatPrepRange(currentPrepRange(toPrepTime(store.settings), new Date()))}`
            : undefined
        }
        deliveryEnabled={false}
        pickupEnabled={false}
        minDeliveryFee={null}
        openingHours={store.openingHours}
        showEstimatedTimeInHero={store.settings?.showEstimatedTimeInHero}
        showFulfillmentInHero={false}
        showMinOrderValueInHero={false}
        showOpeningHoursInHero={store.settings?.showOpeningHoursInHero}
        logoUrl={store.customization.assets.logo?.url ?? store.logoUrl}
        logoAssetId={store.customization.assets.logo?.id}
        coverUrl={store.customization.assets.cover?.url ?? store.coverUrl}
        coverAssetId={store.customization.assets.cover?.id}
        config={config}
      />
      <CatalogView
        categories={categories}
        offers={offers}
        storeId={store.id}
        storeSlug={store.slug}
        storeOpen={store.availability.acceptingOrders}
        customization={config}
        initialMenu={initialMenu}
        banners={initialMenu ? [] : store.customization.banners}
        showFeaturedProductsSection={store.settings?.showFeaturedProductsSection ?? true}
        cartScopeId={cartScopeId}
        cartHref={`/q/${tableToken}/cart`}
      />
    </>
  );
}
