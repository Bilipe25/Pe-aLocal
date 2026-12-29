import type { ReactNode } from 'react';

import { merchantSiteMetadata } from '@/lib/brand/merchant-metadata';

export const metadata = merchantSiteMetadata('Cardápio digital e pedidos sem comissão');

/** Site para lojistas: só declara o nome e os ícones do sistema. */
export default function MerchantSiteLayout({ children }: { children: ReactNode }) {
  return children;
}
