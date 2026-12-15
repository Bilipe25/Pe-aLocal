import type { MetadataRoute } from 'next';

import type { StoreCustomizationConfig } from '@/schemas/customization';
import { storePwaIconUrl } from '@/features/assets/urls';

export const PEDIDOLOCAL_PWA_COLORS = {
  background: '#FFFDF9',
  theme: '#D9480F',
} as const;

export const PEDIDOLOCAL_PWA_ICONS: NonNullable<MetadataRoute.Manifest['icons']> = [
  {
    src: '/pwa/pedidolocal-icon-v1-192.png',
    sizes: '192x192',
    type: 'image/png',
  },
  {
    src: '/pwa/pedidolocal-icon-v1-512.png',
    sizes: '512x512',
    type: 'image/png',
  },
  {
    src: '/pwa/pedidolocal-maskable-v2-512.png',
    sizes: '512x512',
    type: 'image/png',
    purpose: 'maskable',
  },
];

/** Selo monocromático das notificações no Android (silhueta branca). */
export const PEDIDOLOCAL_NOTIFICATION_BADGE = '/pwa/pedidolocal-badge-mono-v1-96.png';

/**
 * Apps da equipe instaláveis separadamente: cada um tem id, escopo, nome e
 * ícone próprios, para conviver com os outros no mesmo aparelho.
 */
export const PANEL_APPS = {
  painel: {
    name: 'Painel PedidoLocal',
    shortName: 'Painel',
    description: 'Pedidos, cardápio e operação da sua loja.',
    startUrl: '/dashboard',
    themeColor: PEDIDOLOCAL_PWA_COLORS.theme,
    backgroundColor: PEDIDOLOCAL_PWA_COLORS.background,
    orientation: 'any',
    // Só atalhos que toda loja tem: o manifesto é o mesmo para todos os planos,
    // e PDV/Cozinha dependem do plano da loja.
    shortcuts: [
      { name: 'Central de pedidos', shortName: 'Pedidos', url: '/dashboard/orders' },
      { name: 'Catálogo', shortName: 'Catálogo', url: '/dashboard/catalog' },
    ],
    screenshots: [
      { file: 'painel-narrow', formFactor: 'narrow', label: 'Central de pedidos no celular' },
      { file: 'painel-wide', formFactor: 'wide', label: 'Visão geral da operação da loja' },
    ],
  },
  cozinha: {
    name: 'Cozinha PedidoLocal',
    shortName: 'Cozinha',
    description: 'Fila de preparo da cozinha em tempo real.',
    startUrl: '/dashboard/kds',
    themeColor: '#241C15',
    backgroundColor: '#F6F1EB',
    orientation: 'landscape',
    shortcuts: [],
    screenshots: [
      { file: 'cozinha-wide', formFactor: 'wide', label: 'Fila de preparo em três etapas' },
      { file: 'cozinha-narrow', formFactor: 'narrow', label: 'Fila de preparo no celular' },
    ],
  },
  admin: {
    name: 'Admin PedidoLocal',
    shortName: 'Admin',
    description: 'Administração geral da plataforma PedidoLocal.',
    startUrl: '/admin',
    themeColor: '#312E81',
    backgroundColor: '#F7F7F8',
    orientation: 'any',
    shortcuts: [
      { name: 'Estabelecimentos', shortName: 'Lojistas', url: '/admin/tenants' },
      { name: 'Auditoria', shortName: 'Auditoria', url: '/admin/audit' },
    ],
    screenshots: [],
  },
} as const satisfies Record<
  string,
  {
    name: string;
    shortName: string;
    description: string;
    startUrl: string;
    themeColor: string;
    backgroundColor: string;
    orientation: MetadataRoute.Manifest['orientation'];
    /** Atalhos ao tocar e segurar o ícone (Android e desktop). */
    shortcuts: readonly { name: string; shortName: string; url: string }[];
    /** Capturas reais da tela, mostradas na janela de instalação do Chrome. */
    screenshots: readonly { file: string; formFactor: 'narrow' | 'wide'; label: string }[];
  }
>;

export type PanelApp = keyof typeof PANEL_APPS;

export function isPanelApp(value: string): value is PanelApp {
  return Object.prototype.hasOwnProperty.call(PANEL_APPS, value);
}

/** Tamanho em pixels das capturas (390×844 a 2x e 1280×720 a 1,5x). */
export const PANEL_SCREENSHOT_SIZES = { narrow: '780x1688', wide: '1920x1080' } as const;

export function panelScreenshotUrl(file: string): string {
  return `/pwa/screenshots/${file}-v1.webp`;
}

export function panelManifestUrl(app: PanelApp): string {
  return `/pwa/apps/${app}/manifest.webmanifest`;
}

export function panelIconUrl(app: PanelApp, variant: 'icon-192' | 'icon-512' | 'apple'): string {
  if (variant === 'apple') return `/pwa/${app}-apple-touch-v1-180.png`;
  return `/pwa/${app}-icon-v1-${variant === 'icon-192' ? 192 : 512}.png`;
}

export function buildPanelManifest(app: PanelApp): MetadataRoute.Manifest {
  const config = PANEL_APPS[app];
  return {
    name: config.name,
    short_name: config.shortName,
    description: config.description,
    id: `/pwa/apps/${app}`,
    start_url: config.startUrl,
    scope: config.startUrl,
    display: 'standalone',
    orientation: config.orientation,
    background_color: config.backgroundColor,
    theme_color: config.themeColor,
    lang: 'pt-BR',
    dir: 'ltr',
    categories: ['business', 'food', 'productivity'],
    // Tocar no ícone com o app já aberto reaproveita a janela existente.
    launch_handler: { client_mode: ['navigate-existing', 'auto'] },
    ...(config.shortcuts.length
      ? {
          shortcuts: config.shortcuts.map((shortcut) => ({
            name: shortcut.name,
            short_name: shortcut.shortName,
            url: shortcut.url,
            icons: [{ src: panelIconUrl(app, 'icon-192'), sizes: '192x192', type: 'image/png' }],
          })),
        }
      : {}),
    ...(config.screenshots.length
      ? {
          screenshots: config.screenshots.map((shot) => ({
            src: panelScreenshotUrl(shot.file),
            sizes: PANEL_SCREENSHOT_SIZES[shot.formFactor],
            type: 'image/webp',
            form_factor: shot.formFactor,
            label: shot.label,
          })),
        }
      : {}),
    icons: [
      { src: panelIconUrl(app, 'icon-192'), sizes: '192x192', type: 'image/png' },
      { src: panelIconUrl(app, 'icon-512'), sizes: '512x512', type: 'image/png' },
      {
        src: `/pwa/${app}-maskable-v1-512.png`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

/** Metadados (Next) que ligam a página ao app instalável do painel. */
export function panelAppMetadata(app: PanelApp) {
  const config = PANEL_APPS[app];
  return {
    manifest: panelManifestUrl(app),
    icons: {
      icon: [
        { url: panelIconUrl(app, 'icon-192'), sizes: '192x192', type: 'image/png' },
        { url: panelIconUrl(app, 'icon-512'), sizes: '512x512', type: 'image/png' },
      ],
      apple: [{ url: panelIconUrl(app, 'apple'), sizes: '180x180', type: 'image/png' }],
    },
    appleWebApp: { capable: true, title: config.shortName, statusBarStyle: 'default' as const },
  };
}

export interface StorePwaIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: 'any' | 'maskable' | 'monochrome';
}

const SUPPORTED_INSTALLABLE_ICON_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
]);

export function isInstallablePwaIconAsset(asset: {
  mimeType: string;
  width: number;
  height: number;
}): boolean {
  if (!SUPPORTED_INSTALLABLE_ICON_TYPES.has(asset.mimeType.toLowerCase())) return false;
  if (Math.min(asset.width, asset.height) < 192) return false;
  const ratio = asset.width / asset.height;
  return ratio >= 0.9 && ratio <= 1.1;
}

export interface StorePwaManifestInput {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  config: StoreCustomizationConfig;
  iconAssetId: string | null;
}

export function buildStorePwaIcons(assetId: string, backgroundColor: string): StorePwaIcon[] {
  return [
    { src: storePwaIconUrl(assetId, 'any-192'), sizes: '192x192', type: 'image/png' },
    { src: storePwaIconUrl(assetId, 'any-512'), sizes: '512x512', type: 'image/png' },
    {
      src: storePwaIconUrl(assetId, 'maskable-512', backgroundColor),
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ];
}

function shortName(name: string): string {
  const normalized = name.trim() || 'PedidoLocal';
  return Array.from(normalized).slice(0, 30).join('');
}

export function buildGlobalManifest(): MetadataRoute.Manifest {
  return {
    name: 'PedidoLocal',
    short_name: 'PedidoLocal',
    description: 'Peça diretamente da sua loja favorita.',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: PEDIDOLOCAL_PWA_COLORS.background,
    theme_color: PEDIDOLOCAL_PWA_COLORS.theme,
    lang: 'pt-BR',
    dir: 'ltr',
    icons: PEDIDOLOCAL_PWA_ICONS,
  };
}

export function buildStoreManifest(input: StorePwaManifestInput): MetadataRoute.Manifest {
  const encodedSlug = encodeURIComponent(input.slug);
  const startUrl = `/${encodedSlug}`;
  const description =
    input.config.identity.shortDescription.trim() ||
    input.description?.trim() ||
    `Peça online em ${input.name}.`;
  const icons = input.iconAssetId
    ? buildStorePwaIcons(input.iconAssetId, input.config.palette.background)
    : PEDIDOLOCAL_PWA_ICONS;

  return {
    name: input.name,
    short_name: shortName(input.name),
    description,
    id: `/pwa/store/${encodeURIComponent(input.id)}`,
    start_url: startUrl,
    scope: startUrl,
    display: 'standalone',
    background_color: input.config.palette.background,
    theme_color: input.config.palette.primary,
    lang: 'pt-BR',
    dir: 'ltr',
    icons,
  };
}
