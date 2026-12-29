import { menuBannerSchemaReady, previewMenuEnabled } from '@/server/banners/rollout';
import type { PublicStoreAvailabilityInput } from '@/features/stores/availability';
import 'server-only';

import { formatCurrency } from '@/lib/utils';
import { getDb } from '@/server/database/client';
import { couponRejectionMessage } from '@/server/services/checkout-quote.service';
import type { PublicStoreCouponDto, PublicStorefrontBannerDto } from '@/types/storefront';

const DAY_MS = 24 * 60 * 60 * 1_000;

/** Códigos que a própria loja divulga em banners ativos do cardápio. */
export function announcedCouponCodes(banners: Pick<PublicStorefrontBannerDto, 'href'>[]) {
  return [
    ...new Set(
      banners.flatMap(({ href }) => {
        const query = href?.startsWith('/') ? href.split('?')[1] : undefined;
        const code = query ? new URLSearchParams(query).get('coupon') : null;
        return code ? [code] : [];
      }),
    ),
  ];
}

function shortDate(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone }).format(
    date,
  );
}

/** A aba Loja segue a mesma autorização, agenda e posição do cardápio. */
export async function getPublicStoreCoupons(
  store: {
    id: string;
    tenantId: string;
    timeZone: string;
    schedule?: PublicStoreAvailabilityInput;
    banners: Pick<PublicStorefrontBannerDto, 'href'>[];
  },
  now = new Date(),
): Promise<PublicStoreCouponDto[]> {
  if (menuBannerSchemaReady()) {
    if (!previewMenuEnabled() || !store.schedule) return [];
    const { eligibleMenuBannerTargets } = await import('@/server/queries/public-banners');
    const targets = await eligibleMenuBannerTargets(
      { tenantId: store.tenantId, storeId: store.id },
      store.schedule,
    );
    const unique = new Map(
      targets.flatMap((t) =>
        t.kind === 'COUPON' && t.coupon && t.couponId
          ? [[t.couponId, { ...t.coupon, expiresAt: t.couponExpiresAt }] as const]
          : [],
      ),
    );
    return [...unique.values()].map(describeCoupon);
  }
  // Compatibilidade exclusiva com a instalação anterior à transição.
  const codes = announcedCouponCodes(store.banners);
  // Sem cupom divulgado, nenhuma consulta a mais.
  if (codes.length === 0) return [];

  const coupons = await getDb().coupon.findMany({
    where: { tenantId: store.tenantId, storeId: store.id, code: { in: codes }, isActive: true },
    orderBy: [{ expiresAt: { sort: 'asc', nulls: 'last' } }, { code: 'asc' }],
    select: {
      code: true,
      type: true,
      value: true,
      minOrderValue: true,
      maxDiscount: true,
      maxUsages: true,
      usageCount: true,
      isActive: true,
      startsAt: true,
      expiresAt: true,
      _count: {
        select: { reservations: { where: { status: 'ACTIVE', expiresAt: { gt: now } } } },
      },
    },
  });

  return coupons
    .filter(
      (coupon) =>
        couponRejectionMessage(coupon, Number.MAX_SAFE_INTEGER, now, store.timeZone) === null,
    )
    .map(describeCoupon);
  function describeCoupon(
    coupon: import('@/domain/banners/menu-batch').CouponDisplay & { expiresAt: Date | null },
  ) {
    // Vencer à 00:00 do dia 1º quer dizer que o último dia de uso é 31.
    const lastDay = coupon.expiresAt
      ? shortDate(new Date(coupon.expiresAt.getTime() - 1), store.timeZone)
      : null;
    const expiresSoon =
      coupon.expiresAt !== null && coupon.expiresAt.getTime() - now.getTime() <= DAY_MS;
    const validity = !lastDay
      ? `Cupom ${coupon.code}`
      : expiresSoon && lastDay === shortDate(now, store.timeZone)
        ? 'Cupom válido só hoje'
        : `Cupom válido até ${lastDay}`;
    return {
      code: coupon.code,
      title:
        coupon.type === 'PERCENTAGE'
          ? `${coupon.value}% de desconto${coupon.maxDiscount ? `, até ${formatCurrency(coupon.maxDiscount)}` : ''}`
          : `${formatCurrency(coupon.value)} de desconto`,
      detail: coupon.minOrderValue
        ? `${validity} · a partir de ${formatCurrency(coupon.minOrderValue)}`
        : validity,
    };
  }
}
