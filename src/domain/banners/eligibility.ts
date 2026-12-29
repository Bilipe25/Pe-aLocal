import type { MenuBannerKind, StoreOfferModality } from '@prisma/client';
import { isCategoryAvailableAt, type CategorySchedule } from '@/domain/catalog/category-schedule';
import { shiftOfferDate } from '@/domain/offers/editor';
import { isOfferScheduleActive, type OfferSchedule } from '@/domain/offers/schedule';
import { storeWallTimeAsUtc } from '@/features/stores/availability';

export const MAX_LIVE_BANNERS = 3;

export interface BannerTarget {
  kind: MenuBannerKind | null;
  productId: string | null;
  couponId: string | null;
  offerId: string | null;
}
export interface BannerWindow extends BannerTarget {
  isActive: boolean;
  archivedAt: Date | null;
  startsAt: Date | null;
  endsAt: Date | null;
}
export interface BannerContext {
  now: Date;
  timeZone: string;
  acceptingOrders: boolean;
  scheduledSlots?: readonly Date[];
  modality?: StoreOfferModality;
}

export interface ProductState {
  isAvailable: boolean;
  isSoldOut: boolean;
  archivedAt: Date | null;
  basePrice: number;
  category: CategorySchedule & { isActive: boolean; archivedAt: Date | null };
}
export interface OfferState extends OfferSchedule {
  kind: string;
  isActive: boolean;
  archivedAt: Date | null;
  modalities: StoreOfferModality[];
  maxUsesPerCustomer: number | null;
  productPrice: { productId: string; fixedPrice: number } | null;
  exhausted: boolean;
}
export interface Sources {
  products: ReadonlyMap<string, ProductState>;
  offers: ReadonlyMap<string, OfferState>;
  coupons: ReadonlyMap<
    string,
    {
      expiresAt: Date | null;
      rejection: string | null;
      display?: import('./menu-batch').CouponDisplay;
    }
  >;
}

// O último dia da oferta pode terminar na madrugada do dia seguinte.
export function lastOfferInstant(offer: OfferSchedule, timeZone: string) {
  if (!offer.endsOnExclusive) return null;
  const end =
    typeof offer.endsOnExclusive === 'string'
      ? offer.endsOnExclusive.slice(0, 10)
      : offer.endsOnExclusive.toISOString().slice(0, 10);
  let date = shiftOfferDate(end, -1);
  const days = [
    'SUNDAY',
    'MONDAY',
    'TUESDAY',
    'WEDNESDAY',
    'THURSDAY',
    'FRIDAY',
    'SATURDAY',
  ] as const;
  for (
    let offset = 0;
    offset < 6 &&
    offer.weekdays?.length &&
    !offer.weekdays.includes(days[new Date(date).getUTCDay()]);
    offset++
  ) {
    date = shiftOfferDate(date, -1);
  }
  const minute = offer.endMinuteExclusive ?? 0;
  if (offer.startMinute == null || minute < offer.startMinute) date = shiftOfferDate(date, 1);
  const hhmm = [Math.floor(minute / 60), minute % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
  return storeWallTimeAsUtc(date, hhmm, timeZone);
}

export function sourceDeadline(target: BannerTarget, sources: Sources, timeZone: string) {
  if (target.kind === 'OFFER') {
    const offer = sources.offers.get(target.offerId ?? '');
    return offer ? lastOfferInstant(offer, timeZone) : null;
  }
  if (target.kind === 'COUPON')
    return sources.coupons.get(target.couponId ?? '')?.expiresAt ?? null;
  return null;
}

function productReason(product: ProductState | undefined, context: BannerContext, saving: boolean) {
  if (!product || product.archivedAt) return 'Produto removido';
  if (!product.isAvailable) return 'Produto pausado';
  if (product.isSoldOut) return 'Produto esgotado';
  if (!product.category.isActive || product.category.archivedAt) return 'Categoria indisponível';
  if (saving) return null;
  if (
    !context.acceptingOrders &&
    !context.scheduledSlots?.some((slot) =>
      isCategoryAvailableAt(product.category, context.timeZone, slot),
    )
  )
    return 'Categoria indisponível nos horários de agendamento';
  if (!isCategoryAvailableAt(product.category, context.timeZone, context.now))
    return 'Fora do horário da categoria';
  return null;
}

export function sourceReason(
  target: BannerTarget,
  sources: Sources,
  context: BannerContext,
  saving = false,
): string | null {
  switch (target.kind) {
    case 'NOTICE':
      return null;
    case 'COUPON': {
      const coupon = sources.coupons.get(target.couponId ?? '');
      return coupon ? coupon.rejection : 'Cupom removido ou sem divulgação autorizada';
    }
    case 'PRODUCT':
      return productReason(sources.products.get(target.productId ?? ''), context, saving);
    case 'OFFER': {
      const offer = sources.offers.get(target.offerId ?? '');
      if (!offer || offer.archivedAt) return 'Oferta removida';
      if (offer.kind !== 'PRODUCT_FIXED_PRICE' || !offer.productPrice)
        return 'Escolha uma oferta de preço promocional';
      if (!offer.isActive) return 'Oferta pausada';
      const end = lastOfferInstant(offer, context.timeZone);
      if (end && end <= context.now) return 'Oferta encerrada';
      if (!saving && !isOfferScheduleActive(offer, context.timeZone, context.now))
        return 'Fora do horário da oferta';
      if (offer.exhausted) return 'Oferta esgotada';
      if (offer.maxUsesPerCustomer != null) return 'Oferta exige identificação';
      if (
        offer.modalities.length &&
        (!context.modality || !offer.modalities.includes(context.modality))
      )
        return 'Modalidade incompatível ou não confirmada';
      const product = sources.products.get(offer.productPrice.productId);
      const reason = productReason(product, context, saving);
      if (reason || !product) return reason;
      if (offer.productPrice.fixedPrice >= product.basePrice)
        return 'Preço promocional indisponível';
      return null;
    }
    default:
      return 'Formato anterior';
  }
}

export function bannerStatus(banner: BannerWindow, sources: Sources, context: BannerContext) {
  const deadline = sourceDeadline(banner, sources, context.timeZone);
  const end = deadline && banner.endsAt && deadline < banner.endsAt ? deadline : banner.endsAt;
  const state = (reason: string | null, reserved = false) => ({
    reason,
    visible: reason === null,
    reserved,
    endsAt: end,
  });
  if (!banner.kind || banner.archivedAt) return state('Banner indisponível');
  if (!banner.isActive) return state('Desligado por você');
  if (!end || end <= context.now) return state('Prazo encerrado');
  if (
    (banner.kind === 'OFFER' && !banner.offerId) ||
    (banner.kind === 'PRODUCT' && !banner.productId) ||
    (banner.kind === 'COUPON' && !banner.couponId)
  )
    return state('Item removido');
  if (banner.startsAt && banner.startsAt > context.now) return state('Ainda não começou', true);
  if (
    banner.kind !== 'NOTICE' &&
    !context.acceptingOrders &&
    (context.modality === 'DINE_IN' || !context.scheduledSlots?.length)
  )
    return state('Loja fechada', true);
  return state(sourceReason(banner, sources, context), true);
}

// A ordem vem do repositório. Mesmo se a origem for prorrogada após perder a vaga,
// nunca devolva quatro posições nem ocupe a vaga de um produto esgotado.
export function resolveBannerPositions<T extends BannerWindow>(
  rows: T[],
  sources: Sources,
  context: BannerContext,
) {
  let occupied = 0;
  return rows.map((row) => {
    const status = bannerStatus(row, sources, context);
    if (status.reserved && ++occupied > MAX_LIVE_BANNERS) {
      return {
        ...row,
        status: { ...status, reason: 'Sem posição disponível', visible: false, reserved: false },
      };
    }
    return { ...row, status };
  });
}
