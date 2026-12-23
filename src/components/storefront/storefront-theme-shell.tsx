import { getStorefrontThemeStyle, storefrontThemeClass } from '@/features/customization/theme';
import type { StoreCustomizationConfig } from '@/schemas/customization';

import '@/app/storefront.css';

/** Tema da loja fora do layout de `/[storeSlug]`: é o que veste as páginas da mesa. */
export function StorefrontThemeShell({
  config,
  className,
  children,
  ...attributes
}: {
  config: StoreCustomizationConfig;
  className?: string;
  children: React.ReactNode;
  'data-dine-in-context'?: 'true';
}) {
  return (
    <div
      className={['storefront-theme', storefrontThemeClass(config), className]
        .filter(Boolean)
        .join(' ')}
      style={getStorefrontThemeStyle(config)}
      {...attributes}
    >
      {children}
    </div>
  );
}
