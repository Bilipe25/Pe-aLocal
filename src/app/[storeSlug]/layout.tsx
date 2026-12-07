import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';

import { getStorefrontThemeStyle, storefrontLayoutClass } from '@/features/customization/theme';
import { getSiteUrl, getStorefrontCanonicalUrl } from '@/lib/storefront/urls';
import {
  getPublicStoreShellBySlug,
  getPublicStoreSnapshotBySlug,
} from '@/server/queries/public-store';
import { getPublicStorePwaBySlug } from '@/server/queries/public-store-pwa';
import { storePwaIconUrl } from '@/features/assets/urls';

interface StoreLayoutProps {
  children: React.ReactNode;
  params: Promise<{ storeSlug: string }>;
}

export async function generateMetadata({ params }: StoreLayoutProps): Promise<Metadata> {
  const { storeSlug } = await params;
  const [store, pwa] = await Promise.all([
    // Metadata não depende do horário: usa o snapshot cacheado, sem disponibilidade.
    getPublicStoreSnapshotBySlug(storeSlug),
    getPublicStorePwaBySlug(storeSlug),
  ]);

  if (!store) return { title: 'Loja não encontrada', robots: { index: false, follow: false } };

  const config = store.customization.config;
  const title = config.seo.title || store.name;
  const description =
    config.seo.description ||
    config.identity.shortDescription ||
    store.description ||
    `Faça seu pedido em ${store.name}`;
  const socialImage =
    store.customization.assets.socialImage?.url ??
    store.customization.assets.cover?.url ??
    store.coverUrl ??
    store.customization.assets.logo?.url ??
    store.logoUrl;
  const canonical = getStorefrontCanonicalUrl({
    slug: store.slug,
    canonicalUrl: config.seo.canonicalUrl,
    primaryDomainHostname: store.customization.primaryDomain?.hostname,
  });

  return {
    // Sem metadataBase as imagens relativas (/api/store-assets/...) não viram URL absoluta
    // e o WhatsApp/Facebook não mostram a prévia do link.
    metadataBase: getSiteUrl(),
    title: { default: title, template: `%s | ${store.name}` },
    description,
    alternates: canonical ? { canonical } : undefined,
    manifest: `/${encodeURIComponent(store.slug)}/manifest.webmanifest`,
    icons: {
      icon: pwa?.iconAssetId
        ? [
            {
              url: storePwaIconUrl(pwa.iconAssetId, 'any-192'),
              sizes: '192x192',
              type: 'image/png',
            },
          ]
        : [{ url: '/pwa/pedidolocal-icon-v1-192.png', sizes: '192x192', type: 'image/png' }],
      apple: [
        pwa?.iconAssetId
          ? {
              url: storePwaIconUrl(pwa.iconAssetId, 'apple-180'),
              sizes: '180x180',
              type: 'image/png',
            }
          : { url: '/pwa/apple-touch-icon-v1-180.png', sizes: '180x180', type: 'image/png' },
      ],
    },
    appleWebApp: {
      capable: true,
      title: store.name,
      statusBarStyle: 'default',
    },
    robots: { index: config.seo.indexable, follow: config.seo.indexable },
    openGraph: {
      title,
      description,
      type: 'website',
      siteName: store.name,
      locale: 'pt_BR',
      url: canonical ?? `/${encodeURIComponent(store.slug)}`,
      images: socialImage ? [{ url: socialImage, alt: store.name }] : undefined,
    },
    twitter: {
      card: socialImage ? 'summary_large_image' : 'summary',
      title,
      description,
      images: socialImage ? [socialImage] : undefined,
    },
  };
}

export async function generateViewport({ params }: StoreLayoutProps): Promise<Viewport> {
  const { storeSlug } = await params;
  const store = await getPublicStoreShellBySlug(storeSlug);

  return {
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
    themeColor: store?.customization.config.palette.primary ?? '#D9480F',
  };
}

export default async function StoreLayout({ children, params }: StoreLayoutProps) {
  const { storeSlug } = await params;
  const store = await getPublicStoreShellBySlug(storeSlug);

  if (!store) notFound();

  const config = store.customization.config;

  return (
    <div
      className={`storefront-theme ${storefrontLayoutClass(config)} storefront-button-${config.typography.buttonStyle} storefront-cart-${config.layout.cartPresentation.toLowerCase()} min-h-screen`}
      style={getStorefrontThemeStyle(config)}
      data-customization-version={store.customization.publishedVersion}
      data-customization-source={store.customization.source}
    >
      {children}
    </div>
  );
}
