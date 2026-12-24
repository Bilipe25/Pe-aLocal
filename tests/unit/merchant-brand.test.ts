import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  MERCHANT_BRAND_NAME,
  MERCHANT_ICONS,
  MERCHANT_LOGOS,
  MERCHANT_METADATA_ICONS,
} from '@/lib/brand/merchant-brand';
import { merchantMetadata, merchantSiteMetadata } from '@/lib/brand/merchant-metadata';
import {
  buildGlobalManifest,
  buildMerchantSiteManifest,
  buildPanelManifest,
  buildStoreManifest,
} from '@/lib/pwa/manifest';
import { buildWebPushNotification } from '@/lib/web-push/notification';
import { createDefaultCustomization } from '@/features/customization/domain';

/** Tudo que o cliente consumidor vê. */
const CUSTOMER_PATHS = [
  'src/app/[storeSlug]',
  'src/app/q',
  'src/app/layout.tsx',
  'src/app/manifest.ts',
  'src/app/error.tsx',
  'src/app/not-found.tsx',
  'src/app/storefront.css',
  'src/components/storefront',
  'src/components/public-not-found-state.tsx',
  'src/components/pwa/order-push-subscription.tsx',
  'src/features/storefront',
  'src/lib/storefront',
  'src/lib/checkout',
  'src/lib/web-push/notification.ts',
  'src/server/consumer-verification',
  'public/sw.js',
  'public/offline.html',
];

function filesIn(path: string): string[] {
  const absolute = resolve(process.cwd(), path);
  expect(existsSync(absolute), path).toBe(true);
  if (/\.\w+$/.test(path)) return [absolute];
  return readdirSync(absolute, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

describe('marca do lojista', () => {
  it('não aparece em nenhum arquivo do cliente', () => {
    const offenders = CUSTOMER_PATHS.flatMap(filesIn).filter((file) =>
      /pratoca|lib\/brand|components\/brand|merchant-brand/i.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('mantém nome, ícone e identidade do que é do cliente', async () => {
    const store = buildStoreManifest({
      id: 'store-1',
      name: 'Loja',
      slug: 'loja',
      description: null,
      config: createDefaultCustomization(),
      iconAssetId: null,
    });
    const push = await buildWebPushNotification({
      eventId: 'e',
      orderId: 'o',
      orderVersion: 1,
      storeName: 'Loja',
      storeSlug: 'loja',
      publicToken: 't',
      origin: 'https://exemplo.test',
      status: 'READY',
      modality: 'PICKUP',
      iconAssetId: null,
    });
    expect(buildGlobalManifest().name).toBe('PedidoLocal');
    expect(JSON.stringify([buildGlobalManifest(), store, push])).not.toMatch(/pratoca/i);
  });

  it('troca nome e ícone do site sem mudar a identidade do app já instalado', () => {
    const { id, start_url, scope } = buildGlobalManifest();
    expect(buildMerchantSiteManifest()).toMatchObject({
      name: MERCHANT_BRAND_NAME,
      id,
      start_url,
      scope,
    });
  });

  it('declara só arquivos que existem', () => {
    const urls = [
      ...Object.values(MERCHANT_ICONS),
      ...Object.values(MERCHANT_LOGOS).flatMap((logo) => Object.values(logo)),
      ...(buildPanelManifest('painel').screenshots ?? []).map((shot) => shot.src),
      ...(buildPanelManifest('cozinha').screenshots ?? []).map((shot) => shot.src),
    ];
    for (const url of urls) expect(existsSync(join(process.cwd(), 'public', url)), url).toBe(true);
  });

  it('usa o nome novo nos títulos e ícones das áreas do lojista', () => {
    expect(merchantMetadata('Painel').title).toEqual({
      absolute: 'Painel | Pratoca',
      template: '%s | Pratoca',
    });
    expect(merchantSiteMetadata('Entrar')).toMatchObject({
      icons: MERCHANT_METADATA_ICONS,
      appleWebApp: { title: 'Pratoca' },
    });
  });
});
