import { notFound, redirect } from 'next/navigation';

import { storefrontDeliveryOffer } from '@/domain/delivery/storefront-offer';
import { StorefrontCatalogIsland } from '@/components/storefront/storefront-catalog-island';
import { buildMenuJsonLd, serializeJsonLd } from '@/lib/storefront/jsonld';
import { getStorefrontCanonicalUrl } from '@/lib/storefront/urls';
import {
  getPublicCatalog,
  getPublicDeliveryZones,
  getPublicOffers,
  getPublicStoreAvailabilityInput,
  getPublicStoreSnapshotBySlug,
} from '@/server/queries/public-store';
import { getPublicCartFulfillment } from '@/server/queries/public-cart-fulfillment';
import { getPublicLoyaltyPromise } from '@/server/queries/public-loyalty';
import { isStorefrontCartWindowEnabled } from '@/server/storefront-new-look';

/**
 * Vitrine estática com revalidação incremental (ISR).
 *
 * A página não lê cookies, cabeçalhos nem `searchParams`: cupom da URL,
 * atalhos de recompra e aberto/fechado são resolvidos no navegador
 * (`StorefrontCatalogIsland`). Os dados vêm de `unstable_cache` com as tags de
 * `CACHE_TAGS`; as ações do painel chamam `updateTag`, o que expira esta página
 * imediatamente (produtos, preços, horários, fechamento manual e pausa).
 * `revalidate` limita a idade do HTML para mudanças sem tag.
 */
export const revalidate = 60;

/** Nenhuma loja é gerada no build; cada uma é renderizada no primeiro acesso e cacheada. */
export function generateStaticParams(): { storeSlug: string }[] {
  return [];
}

function formatStorefrontEstimate(minMinutes: number, maxMinutes: number) {
  return minMinutes === maxMinutes
    ? `Pronto em ${minMinutes} min`
    : `Pronto em ${minMinutes}–${maxMinutes} min`;
}

interface StorePageProps {
  params: Promise<{ storeSlug: string }>;
}

export default async function StorePage({ params }: StorePageProps) {
  const { storeSlug } = await params;
  const store = await getPublicStoreSnapshotBySlug(storeSlug);

  if (!store) {
    notFound();
  }
  if (store.slug !== storeSlug) {
    // A página é estática e não enxerga a query string; slugs antigos perdem `?coupon=`.
    redirect(`/${store.slug}`);
  }

  const [categories, deliveryZones, offers, availability, loyalty, cartFulfillment] =
    await Promise.all([
      getPublicCatalog(
        store.id,
        store.tenantId,
        store.customization.categoryImages,
        store.timeZone,
      ),
      store.settings?.deliveryEnabled ? getPublicDeliveryZones(store.id) : Promise.resolve([]),
      getPublicOffers(store.id, store.tenantId, store.timeZone),
      getPublicStoreAvailabilityInput(store),
      getPublicLoyaltyPromise(store.id, store.tenantId),
      // Vem do mesmo cache da sacola; aberto ou fechado é decidido no navegador.
      isStorefrontCartWindowEnabled(store.slug)
        ? getPublicCartFulfillment({ id: store.id, slug: store.slug, acceptingOrders: true })
        : Promise.resolve(null),
    ]);
  const deliveryOffer = storefrontDeliveryOffer(store.settings, deliveryZones);
  const minDeliveryFee = deliveryOffer.minDeliveryFee;
  const fullAddress =
    store.address && 'street' in store.address
      ? {
          street: store.address.street,
          number: store.address.number,
          complement: store.address.complement,
          neighborhood: store.address.neighborhood,
          city: store.address.city,
          state: store.address.state,
          zipCode: store.address.zipCode,
        }
      : null;
  const config = store.customization.config;
  const canonicalUrl = getStorefrontCanonicalUrl({
    slug: store.slug,
    canonicalUrl: config.seo.canonicalUrl,
    primaryDomainHostname: store.customization.primaryDomain?.hostname,
  });
  const menuJsonLd = config.seo.indexable ? buildMenuJsonLd(store, categories, canonicalUrl) : null;

  return (
    <>
      {menuJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(menuJsonLd) }}
        />
      )}

      <StorefrontCatalogIsland
        availabilityInput={availability.input}
        availabilityGeneratedAt={availability.generatedAt}
        cartFulfillment={cartFulfillment}
        hero={{
          name: store.name,
          description: store.description,
          estimatedTime: store.settings
            ? formatStorefrontEstimate(
                store.settings.estimatedTimeMinMinutes,
                store.settings.estimatedTimeMaxMinutes,
              )
            : undefined,
          minOrderValue: store.settings?.minOrderValue,
          deliveryEnabled: deliveryOffer.deliveryEnabled,
          pickupEnabled: store.settings?.pickupEnabled,
          minDeliveryFee,
          openingHours: store.openingHours,
          acceptsPix: store.settings?.acceptsPix,
          acceptsCash: store.settings?.acceptsCash,
          acceptsCardOnDelivery: store.settings?.acceptsCardOnDelivery,
          phone: store.phone,
          whatsapp: store.whatsapp,
          fullAddress,
          showEstimatedTimeInHero: store.settings?.showEstimatedTimeInHero,
          showFulfillmentInHero: store.settings?.showFulfillmentInHero,
          showMinOrderValueInHero: store.settings?.showMinOrderValueInHero,
          showOpeningHoursInHero: store.settings?.showOpeningHoursInHero,
          logoUrl: store.customization.assets.logo?.url ?? store.logoUrl,
          logoAssetId: store.customization.assets.logo?.id,
          coverUrl: store.customization.assets.cover?.url ?? store.coverUrl,
          coverAssetId: store.customization.assets.cover?.id,
          config,
        }}
        catalog={{
          categories,
          offers,
          storeId: store.id,
          storeSlug: store.slug,
          customization: config,
          banners: store.customization.banners,
          showFeaturedProductsSection: store.settings?.showFeaturedProductsSection ?? true,
          minOrderValue: store.settings?.minOrderValue,
          loyalty,
        }}
      />

      {config.platformBranding.showPedidoLocalBranding && (
        <footer className="storefront-branding px-4 py-8 text-center text-sm">
          Tecnologia por PedidoLocal
        </footer>
      )}
    </>
  );
}
