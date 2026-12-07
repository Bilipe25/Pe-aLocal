'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';

import { couponCodeSchema } from '@/schemas/checkout';
import { useCartStore } from '@/stores/cart-store';

/**
 * Lê `?coupon=` no navegador e aplica o cupom à sacola. Fica numa ilha
 * cliente dentro de `<Suspense>` para que a página do catálogo não dependa de
 * `searchParams` e possa ser servida estaticamente.
 */
export function CouponFromUrl() {
  const searchParams = useSearchParams();
  const rawCoupon = searchParams.get('coupon');
  const setCouponCode = useCartStore((state) => state.setCouponCode);

  useEffect(() => {
    if (!rawCoupon) return;
    const parsed = couponCodeSchema.safeParse(rawCoupon);
    if (parsed.success) setCouponCode(parsed.data);
  }, [rawCoupon, setCouponCode]);

  return null;
}
