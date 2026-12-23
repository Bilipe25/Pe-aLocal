import type { CSSProperties } from 'react';

import {
  DEFAULT_CUSTOMIZATION,
  evaluateCustomizationContrast,
} from '@/features/customization/domain';
import type { StoreCustomizationConfig } from '@/schemas/customization';

type StorefrontStyle = CSSProperties & Record<`--store-${string}`, string>;

const FONT_FAMILIES = {
  inter: 'var(--font-inter), ui-sans-serif, system-ui, sans-serif',
  bricolage: 'var(--font-bricolage), ui-serif, Georgia, serif',
} as const;

const BASE_SIZES = {
  small: '14px',
  medium: '16px',
  large: '18px',
} as const;

const HEADING_WEIGHTS = {
  semibold: '600',
  bold: '700',
  extrabold: '800',
} as const;

const RADII = {
  none: '0px',
  small: '0.375rem',
  medium: '0.75rem',
  large: '1.25rem',
  pill: '9999px',
} as const;

/** O que está salvo na configuração da loja, sem ajustes. */
function configuredStyle(config: StoreCustomizationConfig): StorefrontStyle {
  return {
    '--store-primary': config.palette.primary,
    '--store-primary-hover': `color-mix(in srgb, ${config.palette.primary} 88%, ${config.palette.text})`,
    '--store-primary-active': `color-mix(in srgb, ${config.palette.primary} 76%, ${config.palette.text})`,
    '--store-primary-foreground': config.palette.buttonText,
    '--store-secondary': config.palette.secondary,
    '--store-accent': config.palette.accent,
    '--store-background': config.palette.background,
    '--store-surface': config.palette.surface,
    '--store-surface-raised': config.palette.surface,
    '--store-surface-muted': `color-mix(in srgb, ${config.palette.surface} 82%, ${config.palette.background})`,
    '--store-text': config.palette.text,
    '--store-text-muted': config.palette.mutedText,
    '--store-muted-text': config.palette.mutedText,
    '--store-border': config.palette.border,
    '--store-skeleton-base': `color-mix(in srgb, ${config.palette.text} 13%, ${config.palette.surface})`,
    '--store-skeleton-highlight': `color-mix(in srgb, ${config.palette.primary} 11%, ${config.palette.surface})`,
    '--store-skeleton-border': `color-mix(in srgb, ${config.palette.text} 14%, ${config.palette.border})`,
    '--store-success': '#3F7D58',
    '--store-warning': '#B86E00',
    '--store-danger': '#C33D3D',
    '--store-focus-ring': config.palette.primary,
    '--store-hero-overlay':
      'linear-gradient(180deg, rgb(0 0 0 / 0.12) 0%, rgb(0 0 0 / 0.3) 42%, rgb(0 0 0 / 0.82) 100%)',
    '--store-shadow-sm': `0 1px 2px color-mix(in srgb, ${config.palette.text} 10%, transparent)`,
    '--store-shadow-md': `0 4px 8px color-mix(in srgb, ${config.palette.text} 13%, transparent)`,
    '--store-shadow-lg': `0 10px 15px -3px color-mix(in srgb, ${config.palette.text} 16%, transparent)`,
    '--store-button-background': config.palette.buttonBackground,
    '--store-button-text': config.palette.buttonText,
    '--store-heading-font': FONT_FAMILIES[config.typography.headingFontKey],
    '--store-body-font': FONT_FAMILIES[config.typography.bodyFontKey],
    '--store-base-size': BASE_SIZES[config.typography.baseSize],
    '--store-heading-weight': HEADING_WEIGHTS[config.typography.headingWeight],
    '--store-radius': RADII[config.typography.borderRadius],
  };
}

type Palette = StoreCustomizationConfig['palette'];

const DEFAULT_PALETTE: Palette = DEFAULT_CUSTOMIZATION.palette;
const DEFAULT_TYPOGRAPHY = DEFAULT_CUSTOMIZATION.typography;

/** Cores de base da vitrine: só trocam juntas, para não misturar com as da loja. */
const STORE_NEUTRALS = {
  background: '#F6F3EE',
  surface: '#FFFFFF',
  text: '#1C1915',
  mutedText: '#5A534B',
  border: '#DED9D1',
} as const satisfies Partial<Palette>;

/**
 * O handoff usa #D9480F, que com texto branco fica em 4,3:1. Este é o tom de
 * ação do painel, com 5,2:1.
 */
const STORE_ACTION = '#C43D0C';

const PLATFORM_FONT = 'var(--font-schibsted), ui-sans-serif, system-ui, sans-serif';
const TITLE_FONT = 'var(--font-newsreader), ui-serif, Georgia, serif';

function sameColor(first: string, second: string) {
  return first.toLowerCase() === second.toLowerCase();
}

function isDefaultColor(palette: Palette, key: keyof Palette) {
  return sameColor(palette[key], DEFAULT_PALETTE[key]);
}

/** Borda fica de fora: é decorativa e já nasce abaixo do mínimo. */
function contrastProblems(config: StoreCustomizationConfig) {
  return new Set(
    evaluateCustomizationContrast(config)
      .filter((item) => item.field !== 'border')
      .map((item) => item.pair),
  );
}

function resolvePalette(config: StoreCustomizationConfig): Palette | null {
  const { palette } = config;
  const keys = Object.keys(STORE_NEUTRALS) as (keyof typeof STORE_NEUTRALS)[];
  if (!keys.every((key) => isDefaultColor(palette, key))) return null;

  const next: Palette = {
    ...palette,
    ...STORE_NEUTRALS,
    primary: isDefaultColor(palette, 'primary') ? STORE_ACTION : palette.primary,
    buttonBackground:
      isDefaultColor(palette, 'buttonBackground') && isDefaultColor(palette, 'buttonText')
        ? STORE_ACTION
        : palette.buttonBackground,
  };

  // O fundo da vitrine é um pouco mais escuro que o padrão salvo: se a cor da loja perder leitura nele,
  // a paleta dela fica como está.
  const before = contrastProblems(config);
  const after = contrastProblems({ ...config, palette: next });
  return [...after].every((pair) => before.has(pair)) ? next : null;
}

/** A loja nunca escolheu outra fonte nem outro estilo pronto. */
function usesDefaultFonts({ theme, typography }: StoreCustomizationConfig) {
  return (
    theme.visualPreset === DEFAULT_CUSTOMIZATION.theme.visualPreset &&
    typography.headingFontKey === DEFAULT_TYPOGRAPHY.headingFontKey &&
    typography.bodyFontKey === DEFAULT_TYPOGRAPHY.bodyFontKey
  );
}

/**
 * Cores, fontes e cantos da vitrine. Troca apenas o que a loja deixou no padrão da
 * plataforma; cor, fonte e canto escolhidos pelo lojista continuam valendo.
 */
export function getStorefrontThemeStyle(config: StoreCustomizationConfig): StorefrontStyle {
  const palette = resolvePalette(config);
  const style = configuredStyle(palette ? { ...config, palette } : config);

  style['--store-title-font'] = style['--store-heading-font'];
  style['--store-title-weight'] = style['--store-heading-weight'];

  if (palette) {
    style['--store-surface-muted'] = '#EFEBE4';
    style['--store-success'] = '#276B43';
    style['--store-warning'] = '#95580A';
    style['--store-danger'] = '#B42318';
  }

  if (usesDefaultFonts(config)) {
    style['--store-heading-font'] = PLATFORM_FONT;
    style['--store-body-font'] = PLATFORM_FONT;
    style['--store-title-font'] = TITLE_FONT;
    if (config.typography.headingWeight === DEFAULT_TYPOGRAPHY.headingWeight) {
      style['--store-title-weight'] = '600';
    }
  }

  if (config.typography.borderRadius === DEFAULT_TYPOGRAPHY.borderRadius) {
    style['--store-radius'] = '1rem';
  }

  return style;
}

export function storefrontLayoutClass(config: StoreCustomizationConfig): string {
  return `storefront-layout-${config.theme.layoutTemplate.toLowerCase().replaceAll('_', '-')}`;
}

export function storefrontPresetClass(config: StoreCustomizationConfig): string {
  return `storefront-preset-${config.theme.visualPreset.toLowerCase().replaceAll('_', '-')}`;
}

/** Classes do tema no contêiner do cardápio: estrutura + preset visual. */
export function storefrontThemeClass(config: StoreCustomizationConfig): string {
  return `${storefrontLayoutClass(config)} ${storefrontPresetClass(config)}`;
}
