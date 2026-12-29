import 'server-only';
import { createHash } from 'node:crypto';
import { metricsEnabled, tapTag } from '@/server/repositories/banner-metrics';
import { buildMenuBatch } from '@/domain/banners/menu-batch';
import type { PublicStorefrontCategoryDto, PublicStorefrontOfferDto } from '@/types/storefront';
import { getPublicStoreAvailabilityInputForTenant } from '@/server/services/store-availability.service';
import type { StoreOfferModality } from '@prisma/client';
import { resolveBannerPositions } from '@/domain/banners/eligibility';
import {
  evaluateEffectiveStoreAvailability,
  type PublicStoreAvailabilityInput,
} from '@/features/stores/availability';
import { canScheduleOrders, listScheduledOrderSlots } from '@/features/stores/scheduling';
import { menuBannerSchemaReady, previewMenuEnabled } from '@/server/banners/rollout';
import { getDb } from '@/server/database/client';
import {
  loadBannerSources,
  menuBanners,
  type BannerScope,
} from '@/server/repositories/menu-banner.repository';

export function bannerStoreContext(
  input: PublicStoreAvailabilityInput,
  now: Date,
  modality?: StoreOfferModality,
) {
  const availability = evaluateEffectiveStoreAvailability(input, now);
  const scheduledSlots =
    modality !== 'DINE_IN' &&
    !availability.acceptingOrders &&
    input.scheduling &&
    canScheduleOrders(availability, input.scheduling)
      ? listScheduledOrderSlots(input, input.scheduling, now).map((slot) => slot.startsAt)
      : [];
  return {
    now,
    timeZone: input.timeZone,
    acceptingOrders: availability.acceptingOrders,
    scheduledSlots,
    modality,
  };
}

// Uso interno. A prévia pública recebe somente os cartões montados por menuBatch.
// Reutiliza o expediente já consultado para a loja. Não exporta o objeto administrativo.
export async function eligibleMenuBannerTargets(
  scope: BannerScope,
  input: PublicStoreAvailabilityInput,
  modality?: StoreOfferModality,
  versions?: Map<string, number>,
) {
  if (!menuBannerSchemaReady()) return [];
  const db = getDb();
  const plan = await db.storeEntitlement.findFirst({
    where: scope,
    select: { combosPromotionsEnabled: true },
  });
  if (!plan?.combosPromotionsEnabled) return [];
  const now = new Date();
  const rows = await menuBanners(db, scope, now);
  if (!rows.length) return [];
  if (versions) for (const row of rows) versions.set(row.id, row.version);
  const sources = await loadBannerSources(db, scope, rows, now, input.timeZone);
  const context = bannerStoreContext(input, now, modality);
  return resolveBannerPositions(rows, sources, context)
    .filter((row) => row.status.visible)
    .map(({ id, kind, offerId, productId, couponId, title, subtitle, badgeText, status }) => ({
      id,
      kind,
      offerId,
      productId: productId ?? sources.offers.get(offerId ?? '')?.productPrice?.productId ?? null,
      currentBase: sources.products.get(
        productId ?? sources.offers.get(offerId ?? '')?.productPrice?.productId ?? '',
      )?.basePrice,
      fixedPrice: sources.offers.get(offerId ?? '')?.productPrice?.fixedPrice,
      couponId,
      couponExpiresAt: couponId ? (sources.coupons.get(couponId)?.expiresAt ?? null) : null,
      coupon: kind === 'COUPON' && couponId ? sources.coupons.get(couponId)?.display : undefined,
      badgeText,
      endsAt: status.endsAt,
      ...(kind === 'NOTICE' ? { title, subtitle } : {}),
    }));
}

export { previewMenuEnabled };
export async function menuBatch(
  store: { id: string; tenantId: string },
  categories: PublicStorefrontCategoryDto[],
  offers: PublicStorefrontOfferDto[],
  table: boolean,
  input?: PublicStoreAvailabilityInput,
) {
  if (!previewMenuEnabled()) return undefined;
  try {
    const available =
      input ?? (await getPublicStoreAvailabilityInputForTenant(store.tenantId, store.id));
    const versions = metricsEnabled() ? new Map<string, number>() : undefined;
    const targets = await eligibleMenuBannerTargets(
      { tenantId: store.tenantId, storeId: store.id },
      available,
      table ? 'DINE_IN' : undefined,
      versions,
    );
    const batch = buildMenuBatch(targets, categories, offers, available.timeZone, new Date());
    // A revisão inclui apenas o catálogo público. Não exige uma segunda leitura do banco.
    batch.catalogRevision = createHash('sha256').update(JSON.stringify(categories)).digest('hex');
    if (versions)
      for (const card of batch.cards) {
        const version = versions.get(card.id);
        if (version != null) card.metricsTag = tapTag(card.id, version);
      }
    return batch;
  } catch {
    return { cards: [], validForMs: 60000 };
  }
}
