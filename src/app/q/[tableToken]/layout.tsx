import type { Metadata, Viewport } from 'next';

import { OrderSentHost } from '@/components/storefront/order-sent-host';
import { StorefrontThemeShell } from '@/components/storefront/storefront-theme-shell';
import { getDineInStorefrontContext } from '@/server/services/dine-in-storefront.service';

export const metadata: Metadata = {
  robots: { index: false, follow: false, noarchive: true, nocache: true },
  referrer: 'no-referrer',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function DineInLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ tableToken: string }>;
}) {
  const { tableToken } = await params;
  const context = await getDineInStorefrontContext(tableToken);
  // Mesa pausada ou desativada: a loja é conhecida, então o aviso já usa o tema dela.
  const store = 'store' in context ? context.store : null;
  if (!store) return children;

  const config = store.customization.config;

  return (
    <StorefrontThemeShell
      config={config}
      className={`storefront-button-${config.typography.buttonStyle} storefront-cart-${config.layout.cartPresentation.toLowerCase()} min-h-screen`}
      data-dine-in-context="true"
    >
      {children}
      <OrderSentHost />
    </StorefrontThemeShell>
  );
}
