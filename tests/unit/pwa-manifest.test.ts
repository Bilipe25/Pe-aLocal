import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { MERCHANT_ICONS } from '@/lib/brand/merchant-brand';
import { createDefaultCustomization } from '@/features/customization/domain';
import {
  buildGlobalManifest,
  buildPanelManifest,
  buildStoreManifest,
  PANEL_APPS,
  type PanelApp,
  PEDIDOLOCAL_NOTIFICATION_BADGE,
  PEDIDOLOCAL_PWA_ICONS,
} from '@/lib/pwa/manifest';
import { GET as panelManifestRoute } from '@/app/pwa/apps/[app]/manifest.webmanifest/route';

const PANEL_KEYS = Object.keys(PANEL_APPS) as PanelApp[];

function pngSize(src: string) {
  const png = readFileSync(resolve(process.cwd(), 'public', src.replace(/^\//, '')));
  expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
}

describe('manifests PWA', () => {
  it('declara as dimensões físicas reais dos PNGs estáticos', () => {
    const icons = [
      ...PEDIDOLOCAL_PWA_ICONS,
      { src: '/pwa/apple-touch-icon-v1-180.png', sizes: '180x180' },
    ];
    for (const icon of icons) {
      const path = resolve(process.cwd(), 'public', icon.src.replace(/^\//, ''));
      const png = readFileSync(path);
      expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes);
    }
  });

  it('cria o manifest global instalável com identidade PedidoLocal', () => {
    const manifest = buildGlobalManifest();

    expect(manifest).toMatchObject({
      name: 'PedidoLocal',
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      background_color: '#FFFDF9',
      theme_color: '#D9480F',
      lang: 'pt-BR',
    });
    expect(manifest.icons).toEqual(PEDIDOLOCAL_PWA_ICONS);
  });

  it('usa id estável da loja, slug navegável e cores publicadas', () => {
    const config = createDefaultCustomization();
    config.palette.primary = '#123456';
    config.palette.background = '#F0F0F0';
    config.identity.shortDescription = 'Feito hoje.';

    const manifest = buildStoreManifest({
      id: 'store-1',
      name: 'Padaria da Praça',
      slug: 'padaria-nova',
      description: 'Descrição antiga',
      config,
      iconAssetId: null,
    });

    expect(manifest).toMatchObject({
      id: '/pwa/store/store-1',
      start_url: '/padaria-nova',
      scope: '/padaria-nova',
      theme_color: '#123456',
      background_color: '#F0F0F0',
      description: 'Feito hoje.',
    });
  });

  it('prioriza o ícone white-label válido e conserva o fallback', () => {
    const manifest = buildStoreManifest({
      id: 'store-1',
      name: 'Loja',
      slug: 'loja',
      description: null,
      config: createDefaultCustomization(),
      iconAssetId: 'icon-1',
    });

    expect(manifest.icons).toEqual([
      expect.objectContaining({
        src: '/api/store-assets/icon-1?variant=pwa-any-192',
        sizes: '192x192',
      }),
      expect.objectContaining({
        src: '/api/store-assets/icon-1?variant=pwa-any-512',
        sizes: '512x512',
      }),
      expect.objectContaining({
        src: '/api/store-assets/icon-1?variant=pwa-maskable-512&background=%23FFFDF9',
        purpose: 'maskable',
      }),
    ]);
  });

  it('separa painel, cozinha e admin em apps com id, escopo e nome próprios', () => {
    const manifests = PANEL_KEYS.map((app) => buildPanelManifest(app));

    expect(manifests.map((manifest) => manifest.start_url)).toEqual([
      '/dashboard',
      '/dashboard/kds',
      '/admin',
    ]);
    expect(new Set(manifests.map((manifest) => manifest.id)).size).toBe(3);
    expect(manifests.map((manifest) => manifest.id)).not.toContain(buildGlobalManifest().id);
    for (const manifest of manifests) {
      expect(manifest.scope).toBe(manifest.start_url);
      expect(manifest.display).toBe('standalone');
      expect(manifest.short_name!.length).toBeLessThanOrEqual(12);
    }
    expect(buildPanelManifest('cozinha').orientation).toBe('landscape');
  });

  it('aponta ícones dos apps e selo de notificação para PNGs com as dimensões declaradas', () => {
    for (const app of PANEL_KEYS) {
      const icons = buildPanelManifest(app).icons ?? [];
      expect(icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
      for (const icon of icons) expect(pngSize(icon.src)).toBe(icon.sizes);
    }
    expect(pngSize(MERCHANT_ICONS.apple180)).toBe('180x180');
    expect(pngSize(MERCHANT_ICONS.favicon32)).toBe('32x32');
    expect(pngSize(PEDIDOLOCAL_NOTIFICATION_BADGE)).toBe('96x96');
  });

  it('serve o manifesto de cada app e recusa apps desconhecidos', async () => {
    const response = await panelManifestRoute(new Request('http://localhost/'), {
      params: Promise.resolve({ app: 'cozinha' }),
    });
    expect(response.headers.get('content-type')).toContain('application/manifest+json');
    expect(await response.json()).toMatchObject({ name: 'Cozinha Pratoca' });

    const missing = await panelManifestRoute(new Request('http://localhost/'), {
      params: Promise.resolve({ app: 'loja' }),
    });
    expect(missing.status).toBe(404);
  });
});
