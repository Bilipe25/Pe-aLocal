'use client';

import { useEffect } from 'react';

import { playOrderSentSound } from '@/features/storefront/order-sent-sound';

/** Visto que se desenha sozinho: a mesma marca (e o mesmo som) de "deu certo" na loja e na mesa. */
export function OrderSentCheck() {
  useEffect(() => void playOrderSentSound(), []);

  return (
    <svg className="storefront-sent-check" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="16" />
      <polyline points="11,18.5 16,23.5 25.5,13" />
    </svg>
  );
}
