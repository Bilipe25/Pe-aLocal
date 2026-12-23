'use client';

import { usePathname } from 'next/navigation';
import { type MouseEvent, useState } from 'react';

import { CartFab } from '@/components/storefront/cart-fab';
import { storefrontCartHref } from '@/features/storefront/cart-window';
import { openCartWindow } from '@/lib/navigation/cart-window';
import { useIntentPrefetch } from '@/lib/navigation/use-intent-prefetch';

/**
 * Sacola flutuante das abas da loja. Mora no layout: trocar de aba não a desmonta, e ela
 * fica parada no lugar em vez de entrar de novo a cada tela.
 */
export function StorefrontCartBar({ storeId, storeSlug }: { storeId: string; storeSlug: string }) {
  const pathname = usePathname();
  const [intentHref, setIntentHref] = useState<string | null>(null);
  const prefetchOnIntent = useIntentPrefetch(setIntentHref);
  const href = storefrontCartHref(storeSlug);

  if (pathname === `/${storeSlug}/cart`) return null;
  const inCatalog = pathname === `/${storeSlug}` || pathname === `/${storeSlug}/`;

  // No cardápio a sacola sobe por cima dele; nas outras abas o link leva até lá.
  const handleOpen = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (openCartWindow()) event.preventDefault();
  };

  return (
    <CartFab
      storeId={storeId}
      href={href}
      onOpen={handleOpen}
      opensHere={inCatalog}
      // No computador as outras abas já têm "Sacola" no menu do topo.
      className={inCatalog ? undefined : 'is-mobile-only'}
      linkProps={{
        scroll: false,
        prefetch: !inCatalog && intentHref === href ? true : null,
        ...(inCatalog ? undefined : prefetchOnIntent(href)),
      }}
    />
  );
}
