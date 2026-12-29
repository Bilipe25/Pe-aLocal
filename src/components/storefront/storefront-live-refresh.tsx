'use client';

import { useStockRefresh } from '@/hooks/use-stock-refresh';

/** Mantém a página aberta em dia com o que acabou e com o tempo extra. Não desenha nada. */
export function StorefrontLiveRefresh(props: { storeSlug: string; stamp: string }) {
  useStockRefresh(props);
  return null;
}
