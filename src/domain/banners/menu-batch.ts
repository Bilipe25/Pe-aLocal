import type { PublicStorefrontCategoryDto, PublicStorefrontOfferDto } from '@/types/storefront';
import { productPromotionPrices } from '@/features/storefront/offer-presentation';

import { formatCurrency } from '@/lib/utils';
export type CouponDisplay = {
  code: string;
  type: 'FIXED' | 'PERCENTAGE';
  value: number;
  minOrderValue: number | null;
  maxDiscount: number | null;
};
export function couponLabel(end: Date, zone: string, now: Date) {
  const day = new Intl.DateTimeFormat('pt-BR', {
    timeZone: zone,
    day: '2-digit',
    month: '2-digit',
  });
  const hour = new Intl.DateTimeFormat('pt-BR', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(end);
  const last = new Date(end.getTime() - 1);
  const calendar = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const sameDay = calendar.format(last) === calendar.format(now);
  const weekday = new Intl.DateTimeFormat('pt-BR', { timeZone: zone, weekday: 'long' });
  const thisWeek =
    last.getTime() - now.getTime() < 7 * 86400000 && weekday.format(last) !== weekday.format(now);
  const when = sameDay ? 'hoje' : thisWeek ? weekday.format(last) : day.format(last);
  return 'Cupom até ' + when + (hour === '00:00' ? '' : ' às ' + hour.replace(/:00$/, 'h'));
}
export function couponCard(id: string, c: CouponDisplay, label: string) {
  const discount = c.type === 'PERCENTAGE' ? c.value + '%' : formatCurrency(c.value);
  const cap =
    c.type === 'PERCENTAGE' && c.maxDiscount ? ' até ' + formatCurrency(c.maxDiscount) : '';
  return {
    kind: 'COUPON' as const,
    id,
    code: c.code,
    title: discount + ' de desconto' + cap,
    minimum: c.minOrderValue ?? 0,
    label,
  };
}
export type CouponCard = ReturnType<typeof couponCard> & { metricsTag?: string };
export type MenuCard = { metricsTag?: string; id: string; title: string } & (
  | CouponCard
  | { kind: 'NOTICE'; subtitle: string }
  | {
      kind: 'PRODUCT' | 'OFFER';
      productId: string;
      price: number;
      previous: number | null;
      label: string;
      from: boolean;
    }
);
export type BannerBatch = { catalogRevision?: string; cards: MenuCard[]; validForMs: number };

type Target = {
  id: string;
  kind: string | null;
  title?: string;
  subtitle?: string | null;
  productId: string | null;
  offerId: string | null;
  badgeText: string | null;
  endsAt: Date | null;
  currentBase?: number;
  fixedPrice?: number;
  coupon?: CouponDisplay;
};

// Recebe apenas origens elegíveis. O preço precisa existir também na lista.
export function buildMenuBatch(
  targets: Target[],
  categories: PublicStorefrontCategoryDto[],
  offers: PublicStorefrontOfferDto[],
  timeZone: string,
  now: Date,
): BannerBatch {
  const prices = productPromotionPrices(offers);
  const products = new Map(categories.flatMap((c) => c.products.map((p) => [p.id, p] as const)));
  const cards: MenuCard[] = [];
  let validForMs = 60000 - (now.getTime() % 60000);
  for (const t of targets) {
    if (!t.endsAt || t.endsAt <= now || cards.length === 3) continue;
    if (t.kind === 'NOTICE' && t.title && t.subtitle) {
      cards.push({ id: t.id, kind: 'NOTICE', title: t.title, subtitle: t.subtitle });
    } else if (t.kind === 'COUPON' && t.coupon) {
      cards.push(couponCard(t.id, t.coupon, couponLabel(t.endsAt, timeZone, now)));
    } else if (t.kind === 'PRODUCT' || t.kind === 'OFFER') {
      const offer = offers.find((o) => o.id === t.offerId);
      const id =
        t.kind === 'PRODUCT'
          ? t.productId
          : offer?.kind === 'PRODUCT_PROMOTION'
            ? offer.product.id
            : null;
      const p = id ? products.get(id) : null;
      if (!p || p.isSoldOut || p.basePrice !== t.currentBase) continue;
      const promo = prices.get(p.id);
      const from = (p.startingPrice ?? 0) > p.basePrice;
      if (promo != null && from) continue;
      if (
        t.kind === 'OFFER' &&
        (offer?.kind !== 'PRODUCT_PROMOTION' ||
          promo !== offer.offerPrice ||
          promo !== t.fixedPrice ||
          p.id !== t.productId)
      )
        continue;
      const label =
        t.kind === 'PRODUCT'
          ? (t.badgeText ?? 'Novidade')
          : offerLabel(now, t.endsAt, timeZone, offer?.schedule?.endMinuteExclusive);
      cards.push({
        kind: t.kind,
        id: t.id,
        title: p.name,
        productId: p.id,
        price: promo ?? (from ? p.startingPrice! : p.basePrice),
        previous: t.kind === 'OFFER' ? p.basePrice : null,
        label,
        from,
      });
    } else continue;
    validForMs = Math.min(validForMs, t.endsAt.getTime() - now.getTime());
  }
  return { cards, validForMs };
}
export function offerLabel(now: Date, end: Date, timeZone: string, minute?: number | null) {
  const day = new Intl.DateTimeFormat('pt-BR', { timeZone });
  const time = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const sameDay = day.format(now) === day.format(end);
  const until = time.format(end);
  const daily =
    minute == null
      ? null
      : String(Math.floor(minute / 60)).padStart(2, '0') +
        ':' +
        String(minute % 60).padStart(2, '0');
  const today =
    daily && daily > time.format(now) && (!sameDay || daily < until)
      ? daily
      : sameDay
        ? until
        : null;
  if (!today && daily) return 'Oferta';
  const hour = (today ?? until).replace(/:00$/, 'h');
  return today ? 'Hoje até as ' + hour : 'Até ' + day.format(end).slice(0, 5) + ' às ' + hour;
}
