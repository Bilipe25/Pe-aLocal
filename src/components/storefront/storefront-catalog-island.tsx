'use client';

import { Suspense, useMemo, type ComponentProps } from 'react';

import { CatalogView } from '@/components/storefront/catalog-view';
import { ConsumerPersonalization } from '@/components/storefront/consumer-personalization';
import { CouponFromUrl } from '@/components/storefront/coupon-from-url';
import { StorefrontCartWindow } from '@/components/storefront/storefront-cart-window';
import { StorefrontHero } from '@/components/storefront/storefront-hero';
import { StorefrontSchedulingProvider } from '@/components/storefront/storefront-scheduling-context';
import { currentPrepRange, formatPrepRange, type PrepTime } from '@/domain/orders/prep-time';
import {
  customerAvailabilityDetail,
  type EffectiveStoreAvailability,
  type PublicStoreAvailabilityInput,
} from '@/features/stores/availability';
import { canScheduleOrders, listScheduledOrderSlots } from '@/features/stores/scheduling';
import {
  withCurrentPrepTime,
  type CartFulfillmentOptions,
} from '@/features/storefront/cart-fulfillment';
import { useMinuteClock } from '@/hooks/use-minute-clock';
import { useStockRefresh } from '@/hooks/use-stock-refresh';
import { useStoreAvailability } from '@/hooks/use-store-availability';
import type { PublicStoreSchedulingDto } from '@/types/storefront';

type HeroProps = Omit<ComponentProps<typeof StorefrontHero>, 'availability' | 'estimatedTime'>;
type CatalogProps = Omit<
  ComponentProps<typeof CatalogView>,
  'storeOpen' | 'initialCouponCode' | 'personalizationSlot' | 'closedNotice'
>;

const NO_OFFERS: NonNullable<CatalogProps['offers']> = [];

/** Aviso do cardápio quando a loja não recebe pedidos agora; `null` com ela aberta. */
export function getClosedNotice(
  availability: EffectiveStoreAvailability | null,
  canSchedule: boolean,
): string | null {
  if (!availability || availability.acceptingOrders) return null;
  if (canSchedule) {
    return 'A loja está fechada agora. Monte o pedido e escolha o horário na hora de finalizar.';
  }
  if (availability.state === 'CLOSED_BY_SCHEDULE') {
    return `A loja está fechada. Você pode ver o cardápio. ${customerAvailabilityDetail(availability)}`;
  }
  if (availability.state === 'PAUSED') {
    return 'Os pedidos estão pausados. Volte em alguns minutos.';
  }
  if (availability.state === 'ON_HOLD') {
    return 'Loja fechada no momento. Você pode ver o cardápio.';
  }
  return 'A loja não está recebendo pedidos agora. Você pode ver o cardápio.';
}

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
  stockStamp = '0',
  prepTime = null,
  cartFulfillment = null,
}: {
  hero: HeroProps;
  catalog: CatalogProps;
  availabilityInput: PublicStoreAvailabilityInput;
  availabilityGeneratedAt: number;
  /** O que estava em falta, e o tempo extra, quando a página foi montada. */
  stockStamp?: string;
  prepTime?: PrepTime | null;
  /** Ausente mantém a sacola como página. */
  cartFulfillment?: CartFulfillmentOptions | null;
}) {
  useStockRefresh({ storeSlug: catalog.storeSlug, stamp: stockStamp });
  const availability = useStoreAvailability({
    storeSlug: catalog.storeSlug,
    input: availabilityInput,
    generatedAt: availabilityGeneratedAt,
  });
  // O servidor revalida o horário no checkout; aqui só decidimos o rótulo do botão.
  const scheduling = useMemo<PublicStoreSchedulingDto | null>(() => {
    const settings = availabilityInput.scheduling;
    if (!availability || !settings || !canScheduleOrders(availability, settings)) return null;
    const slots = listScheduledOrderSlots(availabilityInput, settings, new Date());
    if (slots.length === 0) return null;
    return {
      available: true,
      timeZone: availabilityInput.timeZone,
      slotMinutes: settings.slotMinutes,
      slots: slots.map((slot) => ({
        startsAt: slot.startsAt.toISOString(),
        endsAt: slot.endsAt.toISOString(),
        localDate: slot.localDate,
      })),
    };
  }, [availability, availabilityInput]);
  const canSchedule = scheduling !== null;
  const minute = useMinuteClock();
  const now = minute || availabilityGeneratedAt;
  const fulfillment = useMemo(
    () => cartFulfillment && withCurrentPrepTime(cartFulfillment, now),
    [cartFulfillment, now],
  );

  return (
    <>
      <StorefrontHero
        {...hero}
        availability={availability}
        estimatedTime={
          prepTime ? `Pronto em ${formatPrepRange(currentPrepRange(prepTime, now))}` : undefined
        }
      />

      <StorefrontSchedulingProvider canSchedule={canSchedule}>
        <CatalogView
          {...catalog}
          couponFulfillment={cartFulfillment}
          couponScheduledFor={scheduling?.slots[0]?.startsAt}
          storeOpen={availability ? availability.acceptingOrders : null}
          closedNotice={getClosedNotice(availability, canSchedule)}
          personalizationSlot={
            <ConsumerPersonalization storeId={catalog.storeId} storeSlug={catalog.storeSlug} />
          }
        />
      </StorefrontSchedulingProvider>

      {/* Depois do catálogo: o cupom só é aplicado após a sacola apontar para esta loja. */}
      <Suspense fallback={null}>
        <CouponFromUrl />
      </Suspense>

      {/* Lê `?sacola=1` no navegador: o cardápio continua inteiro no HTML e no cache. */}
      {fulfillment && (
        <Suspense fallback={null}>
          <StorefrontCartWindow
            storeId={catalog.storeId}
            storeSlug={catalog.storeSlug}
            storeName={hero.name}
            availability={availability}
            scheduling={scheduling}
            fulfillmentOptions={fulfillment}
            offers={catalog.offers ?? NO_OFFERS}
          />
        </Suspense>
      )}
    </>
  );
}
