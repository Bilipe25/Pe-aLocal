'use client';

import { Suspense, useMemo, type ComponentProps } from 'react';

import { CatalogView } from '@/components/storefront/catalog-view';
import { ConsumerPersonalization } from '@/components/storefront/consumer-personalization';
import { CouponFromUrl } from '@/components/storefront/coupon-from-url';
import { StorefrontHero } from '@/components/storefront/storefront-hero';
import { StorefrontSchedulingProvider } from '@/components/storefront/storefront-scheduling-context';
import type { PublicStoreAvailabilityInput } from '@/features/stores/availability';
import { canScheduleOrders, listScheduledOrderSlots } from '@/features/stores/scheduling';
import { useStoreAvailability } from '@/hooks/use-store-availability';

type HeroProps = Omit<ComponentProps<typeof StorefrontHero>, 'availability'>;
type CatalogProps = Omit<
  ComponentProps<typeof CatalogView>,
  'storeOpen' | 'initialCouponCode' | 'personalizationSlot'
>;

/**
 * Parte interativa da vitrine estática. Tudo o que depende do relógio, da URL
 * ou do visitante (aberto/fechado, `?coupon=`, atalhos de recompra) é resolvido
 * aqui, no navegador, para que a página do catálogo possa ser cacheada (ISR).
 */
export function StorefrontCatalogIsland({
  hero,
  catalog,
  availabilityInput,
  availabilityGeneratedAt,
}: {
  hero: HeroProps;
  catalog: CatalogProps;
  availabilityInput: PublicStoreAvailabilityInput;
  availabilityGeneratedAt: number;
}) {
  const availability = useStoreAvailability({
    storeSlug: catalog.storeSlug,
    input: availabilityInput,
    generatedAt: availabilityGeneratedAt,
  });
  // O servidor revalida o horário no checkout; aqui só decidimos o rótulo do botão.
  const canSchedule = useMemo(() => {
    const scheduling = availabilityInput.scheduling;
    if (!availability || !scheduling || !canScheduleOrders(availability, scheduling)) return false;
    return listScheduledOrderSlots(availabilityInput, scheduling, new Date()).length > 0;
  }, [availability, availabilityInput]);

  return (
    <>
      <StorefrontHero {...hero} availability={availability} />

      <StorefrontSchedulingProvider canSchedule={canSchedule}>
        <CatalogView
          {...catalog}
          storeOpen={availability ? availability.acceptingOrders : null}
          personalizationSlot={
            <ConsumerPersonalization storeId={catalog.storeId} storeSlug={catalog.storeSlug} />
          }
        />
      </StorefrontSchedulingProvider>

      {/* Depois do catálogo: o cupom só é aplicado após a sacola apontar para esta loja. */}
      <Suspense fallback={null}>
        <CouponFromUrl />
      </Suspense>
    </>
  );
}
