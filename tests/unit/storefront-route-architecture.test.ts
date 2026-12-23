import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const storefrontRoot = path.resolve(process.cwd(), 'src/app/[storeSlug]');

function read(relativePath: string) {
  return fs.readFileSync(path.join(storefrontRoot, relativePath), 'utf8');
}

function listSourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    return entry.isDirectory()
      ? listSourceFiles(target)
      : /\.(ts|tsx)$/.test(entry.name)
        ? [target]
        : [];
  });
}

describe('arquitetura de navegação do storefront', () => {
  it('mantém as três abas e a sacola flutuante sob uma única moldura persistente', () => {
    const tabsLayout = read('(tabs)/layout.tsx');

    expect(tabsLayout).toContain('StorefrontClientStateProvider');
    expect(tabsLayout).toContain('<StorefrontBottomNav');
    expect(tabsLayout).toContain('<StorefrontCartBar');
    expect(fs.existsSync(path.join(storefrontRoot, '(tabs)/(catalog)/page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(storefrontRoot, '(tabs)/cart/page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(storefrontRoot, '(tabs)/orders/page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(storefrontRoot, '(tabs)/mais/page.tsx'))).toBe(true);

    const navOwners = listSourceFiles(storefrontRoot).filter((file) =>
      fs.readFileSync(file, 'utf8').includes('<StorefrontBottomNav'),
    );
    expect(navOwners).toEqual([path.join(storefrontRoot, '(tabs)/layout.tsx')]);
  });

  it('deixa checkout e rastreio fora da moldura de abas', () => {
    expect(fs.existsSync(path.join(storefrontRoot, 'checkout/page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(storefrontRoot, 'order/[token]/page.tsx'))).toBe(true);
    expect(read('checkout/page.tsx')).not.toContain('StorefrontBottomNav');
    expect(read('order/[token]/page.tsx')).not.toContain('StorefrontBottomNav');
  });

  it('limita o skeleton de catálogo à rota de catálogo', () => {
    expect(fs.existsSync(path.join(storefrontRoot, 'loading.tsx'))).toBe(false);
    expect(read('(tabs)/(catalog)/loading.tsx')).toContain('Carregando o cardápio da loja');
    expect(read('(tabs)/cart/loading.tsx')).toContain('StorefrontCartLoading');
    expect(read('(tabs)/orders/loading.tsx')).toContain('OrdersAccountLoading');
  });

  it('usa previews de loading específicos por rota e preserva reduced motion', () => {
    expect(read('(tabs)/cart/loading.tsx')).toContain('StorefrontCartLoading');
    expect(read('(tabs)/orders/loading.tsx')).toContain('OrdersAccountLoading');
    expect(read('(tabs)/mais/loading.tsx')).toContain('StorefrontMoreLoading');
    expect(read('(tabs)/favorites/loading.tsx')).toContain('StorefrontFavoritesLoading');
    expect(read('(tabs)/account/loading.tsx')).toContain('StorefrontAccountLoading');

    const loadingPrimitives = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/storefront/storefront-tab-loading.tsx'),
      'utf8',
    );
    const theme = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/customization/theme.ts'),
      'utf8',
    );
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/app/globals.css'), 'utf8');

    expect(loadingPrimitives).not.toContain('StorefrontTabLoading');
    expect(theme).toContain("'--store-skeleton-base'");
    expect(theme).toContain("'--store-skeleton-highlight'");
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('.storefront-skeleton-block');
    expect(css).toMatch(/\.storefront-skeleton-block[\s\S]*animation: none !important/);
  });

  it('mantém o cardápio estático com a sacola em janela', () => {
    const catalogPage = read('(tabs)/(catalog)/page.tsx');
    const island = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/storefront/storefront-catalog-island.tsx'),
      'utf8',
    );

    // `?sacola=1` é lido só no navegador; no servidor tiraria o cardápio do cache.
    expect(catalogPage).toContain('export const revalidate = 60');
    const catalogCode = catalogPage.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    expect(catalogCode).not.toMatch(/searchParams|cookies\(|headers\(/);
    expect(island).toMatch(/<Suspense fallback=\{null\}>\s*<StorefrontCartWindow/);
    expect(island).not.toContain('useSearchParams');
  });

  it('libera conteúdo estático antes dos dados secundários das abas', () => {
    const cartPage = read('(tabs)/cart/page.tsx');
    const ordersPage = read('(tabs)/orders/page.tsx');
    const ordersLayout = read('(tabs)/orders/layout.tsx');
    const morePage = read('(tabs)/mais/page.tsx');

    expect(cartPage).toContain('const offersPromise = getPublicOffers');
    expect(cartPage).toContain('comboOffers={comboOffersPromise}');
    expect(cartPage).not.toContain('await getPublicOffers');
    expect(cartPage).not.toContain('await offersPromise');
    expect(cartPage).not.toContain('await comboOffersPromise');
    // A lista fica no layout, que não é trocado: assim há um esqueleto só.
    expect(ordersLayout).toContain('<PublicOrderHistory');
    expect(ordersLayout).toContain('getPublicStoreShellBySlug');
    expect(ordersPage).not.toContain('<PublicOrderHistory');
    expect(ordersPage).not.toContain('<Suspense');
    // A Loja só espera leituras públicas em cache; o que é do cliente chega depois.
    expect(morePage).toContain('loyalty={loyalty}');
    expect(morePage).toContain('coupons={coupons}');
    expect(morePage).toContain('account={account}');
    expect(morePage).not.toMatch(
      /await (loyalty|coupons|account|getLoyalty|getPublicStoreCoupons)/,
    );
  });

  it('não manda os estilos do painel para a loja pública', () => {
    const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
    const panelImport = "import '@/app/panel.css'";

    expect(read('src/app/(dashboard)/layout.tsx')).toContain(panelImport);
    expect(read('src/app/(admin)/admin/layout.tsx')).toContain(panelImport);
    for (const file of [
      'src/app/layout.tsx',
      'src/app/[storeSlug]/layout.tsx',
      'src/app/q/[tableToken]/layout.tsx',
      'src/components/storefront/storefront-theme-shell.tsx',
    ]) {
      expect(read(file), file).not.toContain('panel.css');
    }
    expect(read('src/app/globals.css')).not.toMatch(/\.(kds-ticket|overview-card|dining-table)\b/);
  });
});
