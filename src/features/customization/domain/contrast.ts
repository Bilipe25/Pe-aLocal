import type { StoreCustomizationConfig } from '@/schemas/customization';

type Palette = StoreCustomizationConfig['palette'];

export interface ContrastIssue {
  field: keyof Palette;
  pair: string;
  foreground: string;
  background: string;
  ratio: number;
  minimum: number;
  severity: 'error' | 'warning';
  message: string;
}

function channelToLinear(channel: number): number {
  const normalized = channel / 255;
  return normalized <= 0.04045 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const value = hex.slice(1);
  const red = channelToLinear(Number.parseInt(value.slice(0, 2), 16));
  const green = channelToLinear(Number.parseInt(value.slice(2, 4), 16));
  const blue = channelToLinear(Number.parseInt(value.slice(4, 6), 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function issue(
  field: keyof Palette,
  pair: string,
  foreground: string,
  background: string,
  minimum: number,
  severity: ContrastIssue['severity'],
): ContrastIssue | null {
  const ratio = contrastRatio(foreground, background);
  if (ratio >= minimum) return null;
  return {
    field,
    pair,
    foreground,
    background,
    ratio: Number(ratio.toFixed(2)),
    minimum,
    severity,
    message: `${pair}: contraste ${ratio.toFixed(2)}:1; mínimo ${minimum}:1.`,
  };
}

export function evaluateCustomizationContrast(config: StoreCustomizationConfig): ContrastIssue[] {
  const { palette } = config;
  return [
    issue('text', 'Texto sobre fundo', palette.text, palette.background, 4.5, 'error'),
    issue('text', 'Texto sobre cartão', palette.text, palette.surface, 4.5, 'error'),
    issue(
      'buttonText',
      'Texto do botão',
      palette.buttonText,
      palette.buttonBackground,
      4.5,
      'error',
    ),
    issue(
      'mutedText',
      'Texto secundário sobre fundo',
      palette.mutedText,
      palette.background,
      4.5,
      'error',
    ),
    issue(
      'mutedText',
      'Texto secundário sobre cartão',
      palette.mutedText,
      palette.surface,
      4.5,
      'error',
    ),
    issue(
      'buttonBackground',
      'Ação outline sobre fundo',
      palette.buttonBackground,
      palette.background,
      4.5,
      'error',
    ),
    issue(
      'buttonBackground',
      'Ação outline sobre cartão',
      palette.buttonBackground,
      palette.surface,
      4.5,
      'error',
    ),
    issue(
      'buttonText',
      'Texto sobre fundo editorial',
      palette.buttonText,
      palette.secondary,
      4.5,
      'error',
    ),
    issue('primary', 'Links sobre fundo', palette.primary, palette.background, 4.5, 'warning'),
    issue('primary', 'Elemento selecionado', palette.primary, palette.surface, 3, 'warning'),
    issue('border', 'Borda sobre cartão', palette.border, palette.surface, 3, 'warning'),
  ].filter((value): value is ContrastIssue => value !== null);
}

export function hasCriticalContrastIssues(config: StoreCustomizationConfig): boolean {
  return evaluateCustomizationContrast(config).some((item) => item.severity === 'error');
}

// Try the smallest tint or shade that passes on every surface using this color.
function readableTone(color: string, backgrounds: string[], minimum = 4.5) {
  const channels = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  for (let step = 0; step <= 100; step++) {
    for (const end of [0, 255]) {
      const candidate =
        '#' +
        channels
          .map((c) =>
            Math.round(c + ((end - c) * step) / 100)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('');
      if (backgrounds.every((bg) => contrastRatio(candidate, bg) >= minimum)) return candidate;
    }
  }
  return null;
}

export function adjustPaletteContrast(palette: Palette): Palette {
  const next = { ...palette };
  const backgrounds = [next.background, next.surface];
  // A light and a dark surface may have no common readable foreground.
  if (!readableTone(next.text, backgrounds)) {
    next.surface = next.background;
    backgrounds[1] = next.surface;
  }
  for (const key of ['text', 'mutedText', 'buttonBackground', 'primary'] as const) {
    next[key] =
      readableTone(next[key], backgrounds) ??
      readableTone(next[key], [next.background]) ??
      next[key];
  }
  next.border = readableTone(next.border, [next.surface], 3) ?? next.border;
  next.buttonText =
    readableTone(next.buttonText, [next.buttonBackground, next.secondary]) ??
    readableTone(next.buttonText, [next.buttonBackground]) ??
    next.buttonText;
  next.secondary = readableTone(next.secondary, [next.buttonText]) ?? next.secondary;
  return next;
}
