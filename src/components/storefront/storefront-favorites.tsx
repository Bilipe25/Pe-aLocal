'use client';

import { Heart } from 'lucide-react';
import Link from 'next/link';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { ProductCard } from '@/components/storefront/product-card';
import { useLiveOffers } from '@/hooks/use-live-offers';
import { productPromotionPrices } from '@/features/storefront/offer-presentation';
import { useOptionalStorefrontClientState } from '@/components/storefront/storefront-client-state-provider';
import { useStorefrontNewLook } from '@/components/storefront/storefront-look-context';
import type { StoreCustomizationConfig } from '@/schemas/customization';
import { useFavoritesStore } from '@/stores/favorites-store';
import type { PublicStorefrontCategoryDto, PublicStorefrontOfferDto } from '@/types/storefront';

interface StorefrontFavoritesProps {
  storeId: string;
  storeSlug: string;
  categories: PublicStorefrontCategoryDto[];
  customization: StoreCustomizationConfig;
  offers?: PublicStorefrontOfferDto[];
}

function subscribeToHydration() {
  return () => {};
}

export function StorefrontFavorites({
  storeId,
  storeSlug,
  categories,
  customization,
  offers: initialOffers,
}: StorefrontFavoritesProps) {
  const { navigate } = useNavigationTransition();
  const newLook = useStorefrontNewLook();
  const offers = useLiveOffers(storeSlug, initialOffers);
  const promotionalPrices = productPromotionPrices(offers);
  const shellState = useOptionalStorefrontClientState();
  const shellManagesStore = shellState?.storeId === storeId && shellState.storeSlug === storeSlug;
  const locallyHydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  const hydrated = shellManagesStore ? (shellState?.hydrated ?? false) : locallyHydrated;
  const favoritesStoreId = useFavoritesStore((state) => state.storeId);
  const favoriteProductIds = useFavoritesStore((state) => state.productIds);
  const setStore = useFavoritesStore((state) => state.setStore);
  const toggleFavorite = useFavoritesStore((state) => state.toggleFavorite);
  const products = useMemo(() => categories.flatMap((category) => category.products), [categories]);
  const availableProductIds = useMemo(() => products.map((product) => product.id), [products]);

  useEffect(() => {
    if (shellManagesStore) return;
    setStore(storeId, availableProductIds);
  }, [availableProductIds, setStore, shellManagesStore, storeId]);

  const scopedFavoriteIds = useMemo(
    () => (favoritesStoreId === storeId ? favoriteProductIds : []),
    [favoriteProductIds, favoritesStoreId, storeId],
  );
  const favoriteIdSet = useMemo(() => new Set(scopedFavoriteIds), [scopedFavoriteIds]);
  const favoriteProducts = products.filter((product) => favoriteIdSet.has(product.id));

  if (!hydrated) {
    return (
      <div className="storefront-favorites-loading" role="status" aria-live="polite">
        Carregando seus favoritos…
      </div>
    );
  }

  if (favoriteProducts.length === 0) {
    const hasUnavailableFavorites = scopedFavoriteIds.length > 0;
    return (
      <div className="storefront-favorites-empty">
        <span aria-hidden="true">
          <Heart />
        </span>
        <h2>
          {hasUnavailableFavorites ? 'Nenhum favorito disponível agora' : 'Nenhum favorito ainda'}
        </h2>
        <p>
          {hasUnavailableFavorites
            ? 'Os produtos que você salvou não estão disponíveis no cardápio neste momento.'
            : newLook
              ? 'Abra um produto e toque no coração para guardar seus preferidos.'
              : 'Use o coração no cardápio para guardar seus preferidos.'}
        </p>
        <Link href={`/${storeSlug}`}>Ver cardápio</Link>
      </div>
    );
  }

  return (
    <div className="storefront-favorites-grid" aria-label="Produtos favoritos">
      {favoriteProducts.map((product) => (
        <ProductCard
          promotionalPrice={promotionalPrices.get(product.id)}
          key={product.id}
          name={product.name}
          description={product.description}
          basePrice={product.basePrice}
          startingPrice={product.startingPrice}
          isFeatured={product.isFeatured}
          highlight={product.highlight}
          isSoldOut={product.isSoldOut}
          tags={product.tags}
          servesPeople={product.servesPeople}
          imageUrl={product.imageUrl}
          imageAssetId={product.imageAssetId}
          onClick={() => navigate(`/${storeSlug}#product-${product.id}`)}
          onQuickAdd={newLook ? () => navigate(`/${storeSlug}#product-${product.id}`) : undefined}
          disabled={product.isSoldOut}
          showImage={customization.layout.showProductImages}
          showBadges={customization.layout.showProductBadges}
          presentation="GRID"
          isFavorite
          onFavoriteToggle={() => toggleFavorite(product.id)}
        />
      ))}
    </div>
  );
}
