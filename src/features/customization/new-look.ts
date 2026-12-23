import {
  DEFAULT_CUSTOMIZATION,
  evaluateCustomizationContrast,
} from '@/features/customization/domain';
import { getStorefrontThemeStyle, type StorefrontStyle } from '@/features/customization/theme';
import type { StoreCustomizationConfig } from '@/schemas/customization';

type Palette = StoreCustomizationConfig['palette'];

const DEFAULT_PALETTE: Palette = DEFAULT_CUSTOMIZATION.palette;
const DEFAULT_TYPOGRAPHY = DEFAULT_CUSTOMIZATION.typography;

/** Cores de base: só trocam juntas, para não misturar metade nova e metade antiga. */
const NEW_NEUTRALS = {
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
const NEW_ACTION = '#C43D0C';

const PLATFORM_FONT = 'var(--font-schibsted), ui-sans-serif, system-ui, sans-serif';
const TITLE_FONT = 'var(--font-newsreader), ui-serif, Georgia, serif';

function sameColor(first: string, second: string) {
  return first.toLowerCase() === second.toLowerCase();
}

function isDefaultColor(palette: Palette, key: keyof Palette) {
  return sameColor(palette[key], DEFAULT_PALETTE[key]);
}

/** Borda fica de fora: é decorativa e já nasce abaixo do mínimo nos dois visuais. */
function contrastProblems(config: StoreCustomizationConfig) {
  return new Set(
    evaluateCustomizationContrast(config)
      .filter((item) => item.field !== 'border')
      .map((item) => item.pair),
  );
}

function resolvePalette(config: StoreCustomizationConfig): Palette | null {
  const { palette } = config;
  const keys = Object.keys(NEW_NEUTRALS) as (keyof typeof NEW_NEUTRALS)[];
  if (!keys.every((key) => isDefaultColor(palette, key))) return null;

  const next: Palette = {
    ...palette,
    ...NEW_NEUTRALS,
    primary: isDefaultColor(palette, 'primary') ? NEW_ACTION : palette.primary,
    buttonBackground:
      isDefaultColor(palette, 'buttonBackground') && isDefaultColor(palette, 'buttonText')
        ? NEW_ACTION
        : palette.buttonBackground,
  };

  // O fundo novo é um pouco mais escuro: se a cor da loja perder leitura nele,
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
 * Tema da vitrine no visual novo. Troca apenas o que a loja deixou no padrão da
 * plataforma; cor, fonte e canto escolhidos pelo lojista continuam valendo.
 */
export function getStorefrontNewLookStyle(config: StoreCustomizationConfig): StorefrontStyle {
  const palette = resolvePalette(config);
  const style = getStorefrontThemeStyle(palette ? { ...config, palette } : config);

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
