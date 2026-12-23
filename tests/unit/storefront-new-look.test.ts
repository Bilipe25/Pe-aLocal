import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  contrastRatio,
  createDefaultCustomization,
  CUSTOMIZATION_PRESETS,
} from '@/features/customization/domain';
import { getStorefrontNewLookStyle } from '@/features/customization/new-look';
import { getStorefrontThemeStyle } from '@/features/customization/theme';
import {
  isStorefrontCartFulfillmentEnabled,
  isStorefrontCartWindowEnabled,
  isStorefrontOnePageCheckoutEnabled,
  isStorefrontNewLookEnabled,
} from '@/server/storefront-new-look';

function read(file: string) {
  return fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
}

describe('visual novo da vitrine', () => {
  it('troca cores, fontes e cantos de quem usa o padrão da plataforma', () => {
    const style = getStorefrontNewLookStyle(createDefaultCustomization());

    expect(style['--store-background']).toBe('#F6F3EE');
    expect(style['--store-body-font']).toContain('--font-schibsted');
    expect(style['--store-heading-font']).toContain('--font-schibsted');
    expect(style['--store-title-font']).toContain('--font-newsreader');
    expect(style['--store-title-weight']).toBe('600');
    expect(style['--store-radius']).toBe('1rem');
  });

  it('mantém texto e botões legíveis', () => {
    const style = getStorefrontNewLookStyle(createDefaultCustomization());
    const pairs = [
      ['--store-text', '--store-background'],
      ['--store-text-muted', '--store-background'],
      ['--store-text-muted', '--store-surface-muted'],
      ['--store-primary', '--store-background'],
      ['--store-primary-foreground', '--store-primary'],
      ['--store-button-text', '--store-button-background'],
      ['--store-success', '--store-background'],
      ['--store-warning', '--store-background'],
      ['--store-danger', '--store-background'],
    ] as const;

    for (const [foreground, background] of pairs) {
      expect(
        contrastRatio(style[foreground], style[background]),
        `${foreground} sobre ${background}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('preserva a cor da loja que só trocou a cor principal', () => {
    const config = createDefaultCustomization();
    config.palette.primary = '#1D4ED8';
    config.palette.buttonBackground = '#1D4ED8';

    const style = getStorefrontNewLookStyle(config);

    expect(style['--store-primary']).toBe('#1D4ED8');
    expect(style['--store-button-background']).toBe('#1D4ED8');
    expect(style['--store-background']).toBe('#F6F3EE');
  });

  it('não troca o fundo quando a cor da loja perderia leitura nele', () => {
    const config = createDefaultCustomization();
    // Passa por pouco no fundo atual e falharia no novo.
    config.palette.buttonBackground = '#CC4100';
    expect(contrastRatio('#CC4100', config.palette.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#CC4100', '#F6F3EE')).toBeLessThan(4.5);

    const style = getStorefrontNewLookStyle(config);

    expect(style['--store-background']).toBe(config.palette.background);
    expect(style['--store-button-background']).toBe('#CC4100');
  });

  it('preserva as cores e as fontes de quem escolheu outro estilo pronto', () => {
    for (const [name, preset] of Object.entries(CUSTOMIZATION_PRESETS)) {
      if (name === 'CLASSIC') continue;
      const config = createDefaultCustomization();
      config.palette = structuredClone(preset.palette);
      config.typography = structuredClone(preset.typography);
      config.theme = structuredClone(preset.theme);

      const before = getStorefrontThemeStyle(config);
      const after = getStorefrontNewLookStyle(config);
      for (const key of [
        '--store-primary',
        '--store-background',
        '--store-text',
        '--store-button-background',
        '--store-success',
        '--store-heading-font',
        '--store-body-font',
      ] as const) {
        expect(after[key], `${name} ${key}`).toBe(before[key]);
      }
      expect(after['--store-title-font'], name).toBe(before['--store-heading-font']);
    }
  });

  it('não altera a configuração publicada da loja', () => {
    const config = createDefaultCustomization();
    const copy = structuredClone(config);
    getStorefrontNewLookStyle(config);
    expect(config).toEqual(copy);
  });
});

describe('chave do visual novo', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('fica desligada quando a variável está ausente ou vazia', () => {
    vi.stubEnv('STOREFRONT_NEW_LOOK_SLUGS', undefined);
    expect(isStorefrontNewLookEnabled('burger-do-ze')).toBe(false);
    vi.stubEnv('STOREFRONT_NEW_LOOK_SLUGS', ' , ');
    expect(isStorefrontNewLookEnabled('burger-do-ze')).toBe(false);
    expect(isStorefrontNewLookEnabled('')).toBe(false);
  });

  it('liga só as lojas listadas, sem confundir nomes parecidos', () => {
    vi.stubEnv('STOREFRONT_NEW_LOOK_SLUGS', 'outra-loja, Burger-do-Ze');
    expect(isStorefrontNewLookEnabled('burger-do-ze')).toBe(true);
    expect(isStorefrontNewLookEnabled('burger-do-ze-2')).toBe(false);
  });

  it('liga todas com *', () => {
    vi.stubEnv('STOREFRONT_NEW_LOOK_SLUGS', '*');
    expect(isStorefrontNewLookEnabled('qualquer-loja')).toBe(true);
  });
});

describe('chave da entrega na sacola', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['', 'loja', false],
    ['loja', '', false],
    ['loja', 'outra', false],
    ['loja', 'loja', true],
    ['*', 'Loja', true],
  ])('visual novo "%s" e entrega "%s" → %s', (look, fulfillment, expected) => {
    vi.stubEnv('STOREFRONT_NEW_LOOK_SLUGS', look);
    vi.stubEnv('STOREFRONT_CART_FULFILLMENT_SLUGS', fulfillment);
    expect(isStorefrontCartFulfillmentEnabled('loja')).toBe(expected);
  });
});

describe('chave do checkout em uma página', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['', 'loja', false],
    ['loja', '', false],
    ['loja', 'loja', true],
  ])('entrega na sacola "%s" e uma página "%s" → %s', (fulfillment, onePage, expected) => {
    vi.stubEnv('STOREFRONT_NEW_LOOK_SLUGS', 'loja');
    vi.stubEnv('STOREFRONT_CART_FULFILLMENT_SLUGS', fulfillment);
    vi.stubEnv('STOREFRONT_ONE_PAGE_CHECKOUT_SLUGS', onePage);
    expect(isStorefrontOnePageCheckoutEnabled('loja')).toBe(expected);
  });
});

describe('chave da sacola em janela', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['', 'loja', false],
    ['loja', '', false],
    ['loja', 'outra', false],
    ['loja', 'loja', true],
  ])('entrega na sacola "%s" e janela "%s" → %s', (fulfillment, cartWindow, expected) => {
    vi.stubEnv('STOREFRONT_NEW_LOOK_SLUGS', 'loja');
    vi.stubEnv('STOREFRONT_CART_FULFILLMENT_SLUGS', fulfillment);
    vi.stubEnv('STOREFRONT_CART_WINDOW_SLUGS', cartWindow);
    expect(isStorefrontCartWindowEnabled('loja')).toBe(expected);
  });
});

describe('isolamento do visual novo', () => {
  it('prende todas as regras à marca da vitrine', () => {
    const css = read('src/app/storefront-new-look.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...css.matchAll(/([^{}]+)\{/g)]
      .map((match) => match[1]!.trim())
      .filter((selector) => !selector.startsWith('@'));

    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      expect(selector).toMatch(/^\.storefront-theme\[data-store-look='new'\]/);
    }
  });

  it('só é carregado pelas páginas da loja e da mesa', () => {
    const line = "import '@/app/storefront-new-look.css'";
    expect(read('src/app/[storeSlug]/layout.tsx')).toContain(line);
    expect(read('src/components/storefront/storefront-theme-shell.tsx')).toContain(line);
    expect(read('src/app/globals.css')).not.toContain('storefront-new-look.css');
  });

  it('corrige o preço espaçado e os campos sem destaque no fundo novo', () => {
    const css = read('src/app/storefront-new-look.css');
    expect(css).toMatch(
      /\.storefront-bottom-nav-item\.has-cart[\s\S]*?font-variant-numeric: normal/,
    );
    expect(css).toMatch(
      /\.bg-papel:not\(\.min-h-screen\) \{\s*--color-papel: var\(--store-surface\)/,
    );
  });

  it('não liga a marca na mesa nem na prévia do painel', () => {
    expect(read('src/app/[storeSlug]/layout.tsx')).toContain('data-store-look');
    expect(read('src/app/q/[tableToken]/layout.tsx')).not.toContain('data-store-look');
    expect(read('src/components/admin/storefront-preview.tsx')).not.toContain('data-store-look');
  });
});
