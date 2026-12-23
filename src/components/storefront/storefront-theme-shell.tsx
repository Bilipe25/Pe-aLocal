import { StorefrontLookProvider } from '@/components/storefront/storefront-look-context';
import { storefrontThemeClass } from '@/features/customization/theme';
import type { StoreCustomizationConfig } from '@/schemas/customization';
import { getStorefrontStyle, isStorefrontNewLookEnabled } from '@/server/storefront-new-look';

import '@/app/storefront-new-look.css';

/** Tema da loja fora do layout de `/[storeSlug]`: é o que veste as páginas da mesa. */
export function StorefrontThemeShell({
  storeSlug,
  config,
  className,
  children,
  ...attributes
}: {
  storeSlug: string;
  config: StoreCustomizationConfig;
  className?: string;
  children: React.ReactNode;
  'data-dine-in-context'?: 'true';
}) {
  const newLook = isStorefrontNewLookEnabled(storeSlug);

  return (
    <div
      className={['storefront-theme', storefrontThemeClass(config), className]
        .filter(Boolean)
        .join(' ')}
      style={getStorefrontStyle(storeSlug, config)}
      data-store-look={newLook ? 'new' : undefined}
      {...attributes}
    >
      <StorefrontLookProvider newLook={newLook}>{children}</StorefrontLookProvider>
    </div>
  );
}
