import 'server-only';
import type { Prisma } from '@prisma/client';
import type { BannerTarget, Sources } from '@/domain/banners/eligibility';
import { couponRejectionMessage } from '@/server/services/checkout-quote.service';
import { getOfferUsageEligibility } from '@/server/services/offer-usage.service';

export type BannerScope = { tenantId: string; storeId: string };
type Reader = Pick<
  Prisma.TransactionClient,
  'storeBanner' | 'product' | 'storeOffer' | 'coupon' | 'storeOfferUsage'
>;

export function menuBanners(db: Reader, scope: BannerScope, visibleAt?: Date) {
  return db.storeBanner.findMany({
    where: {
      ...scope,
      kind: { not: null },
      ...(visibleAt && { isActive: true, endsAt: { gt: visibleAt } }),
      archivedAt: null,
    },
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      version: true,
      kind: true,
      title: true,
      subtitle: true,
      badgeText: true,
      productId: true,
      offerId: true,
      couponId: true,
      priority: true,
      isActive: true,
      archivedAt: true,
      startsAt: true,
      endsAt: true,
    },
  });
}

// Uma consulta por conjunto de origens. Nunca consulta nome, telefone ou código privado.
export async function loadBannerSources(
  db: Reader,
  scope: BannerScope,
  targets: BannerTarget[],
  now: Date,
  timeZone: string,
): Promise<Sources> {
  const ids = (key: 'productId' | 'offerId' | 'couponId') => [
    ...new Set(targets.flatMap((t) => (t[key] ? [t[key]] : []))),
  ];
  const offerIds = ids('offerId');
  const couponIds = ids('couponId');
  const [offers, coupons] = await Promise.all([
    offerIds.length
      ? db.storeOffer.findMany({
          where: { ...scope, id: { in: offerIds } },
          select: {
            id: true,
            kind: true,
            isActive: true,
            archivedAt: true,
            modalities: true,
            startsOn: true,
            endsOnExclusive: true,
            weekdays: true,
            startMinute: true,
            endMinuteExclusive: true,
            maxTotalUses: true,
            maxUsesPerCustomer: true,
            productPrice: { select: { productId: true, fixedPrice: true } },
          },
        })
      : [],
    couponIds.length
      ? db.coupon.findMany({
          where: { ...scope, id: { in: couponIds }, isPublic: true },
          select: {
            id: true,
            isActive: true,
            startsAt: true,
            expiresAt: true,
            maxUsages: true,
            usageCount: true,
            minOrderValue: true,
            _count: {
              select: {
                reservations: { where: { status: 'ACTIVE', expiresAt: { gt: now }, order: scope } },
              },
            },
          },
        })
      : [],
  ]);
  const productIds = [
    ...new Set([
      ...ids('productId'),
      ...offers.flatMap((o) => (o.productPrice ? [o.productPrice.productId] : [])),
    ]),
  ];
  const [products, denied] = await Promise.all([
    productIds.length
      ? db.product.findMany({
          where: { ...scope, id: { in: productIds }, category: scope },
          select: {
            id: true,
            archivedAt: true,
            isSoldOut: true,
            isAvailable: true,
            basePrice: true,
            category: {
              select: {
                isActive: true,
                archivedAt: true,
                availableWeekdays: true,
                availableStartMinute: true,
                availableEndMinuteExclusive: true,
              },
            },
          },
        })
      : [],
    // Nunca levar a identidade ou a cota de uma pessoa para uma consulta compartilhada.
    getOfferUsageEligibility(
      db,
      scope,
      offers.map(({ id, maxTotalUses }) => ({ id, maxTotalUses })),
      null,
    ),
  ]);
  return {
    products: new Map(products.map((p) => [p.id, p])),
    offers: new Map(offers.map((o) => [o.id, { ...o, exhausted: denied.has(o.id) }])),
    coupons: new Map(
      coupons.map((c) => [
        c.id,
        {
          expiresAt: c.expiresAt,
          rejection: couponRejectionMessage(c, Number.MAX_SAFE_INTEGER, now, timeZone),
        },
      ]),
    ),
  };
}
