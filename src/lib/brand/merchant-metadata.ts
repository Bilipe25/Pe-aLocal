import type { Metadata } from 'next';

import { MERCHANT_BRAND_NAME, MERCHANT_METADATA_ICONS } from '@/lib/brand/merchant-brand';

/**
 * Metadados das áreas do lojista. O layout raiz também serve o cardápio e guarda o
 * nome antigo; por isso cada área declara os seus, com o título completo.
 */
export function merchantMetadata(title: string, suffix: string = MERCHANT_BRAND_NAME) {
  return {
    title: { absolute: `${title} | ${MERCHANT_BRAND_NAME}`, template: `%s | ${suffix}` },
    authors: [{ name: MERCHANT_BRAND_NAME }],
    openGraph: { type: 'website', locale: 'pt_BR', siteName: MERCHANT_BRAND_NAME },
  } satisfies Metadata;
}

/** Páginas do lojista fora do painel: site, login e avisos de acesso. */
export function merchantSiteMetadata(title: string) {
  return {
    ...merchantMetadata(title),
    manifest: '/pwa/apps/site/manifest.webmanifest',
    icons: MERCHANT_METADATA_ICONS,
    appleWebApp: { capable: true, title: MERCHANT_BRAND_NAME, statusBarStyle: 'default' },
  } satisfies Metadata;
}
