import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { StorePurchaseHeader } from '@/components/storefront/store-purchase-header';
import { StorefrontFavorites } from '@/components/storefront/storefront-favorites';
import {
  getPublicCatalog,
  getPublicStoreBySlug,
  getPublicOffers,
} from '@/server/queries/public-store';

interface FavoritesPageProps {
  params: Promise<{ storeSlug: string }>;
}

export const metadata: Metadata = {
  title: 'Favoritos',
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nocache: true,
  },
};

export default async function FavoritesPage({ params }: FavoritesPageProps) {
  const { storeSlug } = await params;
  const store = await getPublicStoreBySlug(storeSlug);

  if (!store) notFound();
  if (store.slug !== storeSlug) redirect(`/${store.slug}/favorites`);

  const categories = await getPublicCatalog(
    store.id,
    store.tenantId,
    store.customization.categoryImages,
    store.timeZone,
  );

  return (
    <div className="storefront-page-bottom-safe">
      <StorePurchaseHeader
        backHref={`/${store.slug}/mais`}
        backLabel="Voltar para a loja"
        title="Favoritos"
        storeName={store.name}
        logoImageUrl={store.customization.assets.logo?.url ?? store.logoUrl}
        logoImageAssetId={store.customization.assets.logo?.id ?? null}
      />
      <main className="storefront-favorites-main storefront-content-arrival">
        <StorefrontFavorites
          storeId={store.id}
          storeSlug={store.slug}
          categories={categories}
          offers={await getPublicOffers(store.id, store.tenantId, store.timeZone)}
          customization={store.customization.config}
        />
      </main>
    </div>
  );
}
