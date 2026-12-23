import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  contrastRatio,
  createDefaultCustomization,
  CUSTOMIZATION_PRESETS,
} from '@/features/customization/domain';
import { getStorefrontThemeStyle } from '@/features/customization/theme';

function read(file: string) {
  return fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
}

describe('tema da vitrine', () => {
  it('troca cores, fontes e cantos de quem usa o padrão da plataforma', () => {
    const style = getStorefrontThemeStyle(createDefaultCustomization());

    expect(style['--store-background']).toBe('#F6F3EE');
    expect(style['--store-body-font']).toContain('--font-schibsted');
    expect(style['--store-heading-font']).toContain('--font-schibsted');
    expect(style['--store-title-font']).toContain('--font-newsreader');
    expect(style['--store-title-weight']).toBe('600');
    expect(style['--store-radius']).toBe('1rem');
  });

  it('mantém texto e botões legíveis', () => {
    const style = getStorefrontThemeStyle(createDefaultCustomization());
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

    const style = getStorefrontThemeStyle(config);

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

    const style = getStorefrontThemeStyle(config);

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

      const style = getStorefrontThemeStyle(config);
      expect(style['--store-primary'], name).toBe(preset.palette.primary);
      expect(style['--store-background'], name).toBe(preset.palette.background);
      expect(style['--store-text'], name).toBe(preset.palette.text);
      expect(style['--store-button-background'], name).toBe(preset.palette.buttonBackground);
      expect(style['--store-body-font'], name).not.toContain('--font-schibsted');
      expect(style['--store-title-font'], name).toBe(style['--store-heading-font']);
    }
  });

  it('não altera a configuração publicada da loja', () => {
    const config = createDefaultCustomization();
    const copy = structuredClone(config);
    getStorefrontThemeStyle(config);
    expect(config).toEqual(copy);
  });
});

describe('estilos da vitrine', () => {
  it('prende todas as regras à marca da vitrine', () => {
    const css = read('src/app/storefront.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...css.matchAll(/([^{}]+)\{/g)]
      .map((match) => match[1]!.trim())
      .filter((selector) => !selector.startsWith('@'));

    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      expect(selector).toMatch(/^\.storefront-theme\.storefront-theme/);
    }
  });

  it('só é carregado pela loja, pela mesa e pela prévia do painel', () => {
    const line = "import '@/app/storefront.css'";
    expect(read('src/app/[storeSlug]/layout.tsx')).toContain(line);
    expect(read('src/components/storefront/storefront-theme-shell.tsx')).toContain(line);
    expect(read('src/components/admin/storefront-preview.tsx')).toContain(line);
    expect(read('src/app/globals.css')).not.toContain('storefront.css');
  });

  it('corrige o preço espaçado e os campos sem destaque no fundo novo', () => {
    const css = read('src/app/storefront.css');
    expect(css).toMatch(
      /\.storefront-bottom-nav-item\.has-cart[\s\S]*?font-variant-numeric: normal/,
    );
    expect(css).toMatch(
      /\.bg-papel:not\(\.min-h-screen\) \{\s*--color-papel: var\(--store-surface\)/,
    );
  });
});
