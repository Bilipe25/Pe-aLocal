import 'server-only';
import { bannerMetrics } from '@/server/repositories/banner-metrics';
import { publicBannerCoupons } from '@/server/repositories/menu-banner.repository';
import { couponRejectionMessage } from '@/server/services/checkout-quote.service';
import { couponCard } from '@/domain/banners/menu-batch';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import { Permission, hasTenantPermission } from '@/server/permissions';
import {
  getPublicCatalog,
  getPublicOffers,
  getPublicStoreBySlug,
} from '@/server/queries/public-store';
import { listMenuBanners } from '@/server/services/menu-banner.service';
import { menuBannerSchemaReady } from '@/server/banners/rollout';
import { getDb } from '@/server/database/client';
import { lastOfferInstant } from '@/domain/banners/eligibility';
import { productPromotionPrices } from '@/features/storefront/offer-presentation';
import type { Choice, PanelData, Row, Target } from './model';

export async function panelData(): Promise<PanelData | null> {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_OFFERS);
  if (!menuBannerSchemaReady()) return null;
  const { id: storeId, timeZone } = store;
  const { tenantId } = session;
  const scope = { tenantId, storeId };
  const [entries, publicStore, catalog, offers, coupons, definitions, metrics] = await Promise.all([
    listMenuBanners(storeId),
    getPublicStoreBySlug(store.slug),
    getPublicCatalog(storeId, tenantId, [], timeZone),
    getPublicOffers(storeId, tenantId, timeZone),
    publicBannerCoupons(getDb(), scope, new Date()),
    getDb().storeOffer.findMany({
      where: { ...scope, kind: 'PRODUCT_FIXED_PRICE', archivedAt: null },
      select: {
        id: true,
        isActive: true,
        startsOn: true,
        endsOnExclusive: true,
        startMinute: true,
        endMinuteExclusive: true,
        weekdays: true,
        modalities: true,
        maxUsesPerCustomer: true,
        maxTotalUses: true,
        productPrice: { select: { productId: true, fixedPrice: true } },
      },
    }),
    bannerMetrics(scope),
  ]);
  const theme =
    publicStore?.id === storeId && publicStore.tenantId === tenantId
      ? publicStore.customization
      : null;
  const now = new Date();
  const rows: Row[] = entries.flatMap((e) => {
    if (!e.kind || !e.endsAt) return [];
    const target: Target =
      e.kind === 'NOTICE'
        ? { kind: e.kind, title: e.title, subtitle: e.subtitle ?? '' }
        : e.kind === 'COUPON'
          ? { kind: e.kind, couponId: e.couponId ?? '' }
          : e.kind === 'PRODUCT'
            ? { kind: e.kind, productId: e.productId ?? '', badgeText: e.badgeText ?? 'Novidade' }
            : { kind: e.kind, offerId: e.offerId ?? '' };
    return [
      {
        id: e.id,
        metrics: metrics ? (metrics.get(e.id) ?? { taps: 0, orders: 0 }) : null,
        version: e.version,
        active: e.isActive,
        visible: e.status.visible,
        reserved: e.status.reserved,
        reason: e.status.reason,
        endsAt: (e.status.endsAt ?? e.endsAt).toISOString(),
        target,
      },
    ];
  });
  const choices: Choice[] = coupons.map((c) => ({
    id: c.id,
    deadline: c.expiresAt?.toISOString() ?? null,
    available: !couponRejectionMessage(c, Number.MAX_SAFE_INTEGER, now, timeZone),
    card: couponCard(c.id, c, 'Cupom'),
  }));
  const prices = productPromotionPrices(offers);
  const products = new Map(catalog.flatMap((c) => c.products.map((p) => [p.id, p] as const)));
  for (const p of products.values()) {
    const from = (p.startingPrice ?? 0) > p.basePrice;
    const promo = prices.get(p.id);
    const product = theme?.config.layout.showProductImages === false ? undefined : p;
    choices.push({
      id: p.id,
      product,
      deadline: null,
      available: !p.isSoldOut && !(from && promo != null),
      card: {
        id: p.id,
        productId: p.id,
        kind: 'PRODUCT',
        title: p.name,
        price: promo ?? (from ? p.startingPrice! : p.basePrice),
        previous: null,
        from,
        label: 'Novidade',
      },
    });
  }
  for (const o of definitions) {
    const pp = o.productPrice;
    if (!pp) continue;
    const p = products.get(pp.productId);
    if (!p) continue;
    const deadline = lastOfferInstant(o, timeZone);
    const available =
      o.isActive &&
      !p.isSoldOut &&
      (!deadline || deadline > now) &&
      !o.modalities.length &&
      o.maxUsesPerCustomer == null &&
      o.maxTotalUses == null &&
      pp.fixedPrice < p.basePrice &&
      (p.startingPrice ?? 0) <= p.basePrice;
    choices.push({
      id: o.id,
      endMinute: o.endMinuteExclusive,
      deadline: deadline?.toISOString() ?? null,
      available,
      product: theme?.config.layout.showProductImages === false ? undefined : p,
      card: {
        id: o.id,
        kind: 'OFFER',
        productId: p.id,
        title: p.name,
        label: 'Oferta',
        price: pp.fixedPrice,
        previous: p.basePrice,
        from: false,
      },
    });
  }
  for (const row of rows) {
    const t = row.target;
    if (t.kind === 'NOTICE' || t.kind === 'COUPON' || !row.visible) continue;
    const choice = choices.find(
      (c) => c.card.kind === t.kind && c.id === (t.kind === 'PRODUCT' ? t.productId : t.offerId),
    );
    if (
      !choice?.available ||
      (t.kind === 'OFFER' &&
        choice.card.kind === 'OFFER' &&
        prices.get(choice.card.productId) !== choice.card.price)
    ) {
      row.visible = false;
      row.reason = 'Sem preço disponível no cardápio';
    }
  }
  return {
    storeId,
    timeZone,
    now: now.toISOString(),
    name: store.name,
    color: theme?.config.palette.primary ?? '#164333',
    cover:
      theme?.config.layout.showCover === false
        ? null
        : (theme?.assets.cover?.url ??
          (publicStore?.id === storeId && publicStore.tenantId === tenantId
            ? publicStore.coverUrl
            : null)),
    rows,
    choices,
    categories: catalog.slice(0, 4).map((c) => c.name),
    canEdit: hasTenantPermission(session, Permission.MANAGE_OFFERS),
  };
}
