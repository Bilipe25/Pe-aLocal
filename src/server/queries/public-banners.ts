import 'server-only';
import type { StoreOfferModality } from '@prisma/client';
import { resolveBannerPositions } from '@/domain/banners/eligibility';
import {
  evaluateEffectiveStoreAvailability,
  type PublicStoreAvailabilityInput,
} from '@/features/stores/availability';
import { canScheduleOrders, listScheduledOrderSlots } from '@/features/stores/scheduling';
import { menuBannerSchemaReady } from '@/server/banners/rollout';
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

// Uso interno. A etapa 1 não conecta este resolvedor a nenhuma rota pública.
// Reutiliza o expediente já consultado para a loja. Não exporta o objeto administrativo.
export async function eligibleMenuBannerTargets(
  scope: BannerScope,
  input: PublicStoreAvailabilityInput,
  modality?: StoreOfferModality,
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
  const sources = await loadBannerSources(db, scope, rows, now, input.timeZone);
  const context = bannerStoreContext(input, now, modality);
  return resolveBannerPositions(rows, sources, context)
    .filter((row) => row.status.visible)
    .map(({ id, kind, offerId, productId, couponId, title, subtitle, badgeText, status }) => ({
      id,
      kind,
      offerId,
      productId,
      couponId,
      badgeText,
      endsAt: status.endsAt,
      ...(kind === 'NOTICE' ? { title, subtitle } : {}),
    }));
}
