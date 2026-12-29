import 'server-only';
import { menuBannerSchemaReady, previewMenuEnabled } from '@/server/banners/rollout';

import { isBlockedByStock, withoutOutOfStock } from '@/domain/catalog/option-stock';
import { minimumRequiredOptionsCharge } from '@/domain/catalog/pizza-sizes';
import { getStoreStockEffect } from '@/server/queries/out-of-stock';
import { isCategoryAvailableAt, type CategorySchedule } from '@/domain/catalog/category-schedule';
import { cache } from 'react';
import { unstable_cache } from 'next/cache';

import { PUBLIC_TENANT_STATUSES } from '@/domain/tenants/public-visibility';
import { resolvePublicCustomization } from '@/features/customization/public';
import { storeAssetUrl } from '@/features/assets/urls';
import {
  getMercadoPagoPublicKey,
  isMercadoPagoEnabled,
  isMercadoPagoOrdersCredentialReady,
} from '@/lib/mercado-pago/config';
import type { RankedCartRecommendation } from '@/features/storefront/cart-recommendations';
import { CACHE_TAGS } from '@/server/cache';
import { getDb } from '@/server/database/client';
import * as bannerRepo from '@/server/repositories/store-banner.repository';
import * as domainRepo from '@/server/repositories/store-domain.repository';
import {
  getEffectiveStoreAvailabilityForTenant,
  getPublicStoreAvailabilityInputForTenant,
} from '@/server/services/store-availability.service';
import {
  getStoreSchedulingStateForTenant,
  toPublicStoreScheduling,
} from '@/server/services/store-scheduling.service';
import type { EffectiveStoreAvailability } from '@/features/stores/availability';
import { canScheduleOrders } from '@/features/stores/scheduling';
import type {
  PublicDeliveryZoneDto,
  PublicStoreSchedulingDto,
  PublicStorefrontBannerDto,
  PublicStorefrontCategoryDto,
  PublicStorefrontCategoryImageDto,
  PublicStorefrontProductDetailDto,
} from '@/types/storefront';

const PUBLIC_CACHE_SECONDS = 60;

/**
 * Horários agendáveis, recalculados a cada request. Só consulta o expediente quando
 * o recurso está ligado e o estado da loja permite agendar.
 */
async function resolvePublicScheduling(
  store: {
    id: string;
    tenantId: string;
    settings: { schedulingEnabled?: boolean; schedulingAllowWhileOpen?: boolean } | null;
  },
  availability: EffectiveStoreAvailability,
): Promise<PublicStoreSchedulingDto | null> {
  const settings = {
    enabled: Boolean(store.settings?.schedulingEnabled),
    allowWhileOpen: Boolean(store.settings?.schedulingAllowWhileOpen),
  };
  if (!canScheduleOrders(availability, settings)) return null;
  const state = await getStoreSchedulingStateForTenant(store.tenantId, store.id);
  return state.canSchedule ? toPublicStoreScheduling(state) : null;
}

const publicStoreSelect = {
  id: true,
  tenantId: true,
  name: true,
  slug: true,
  timeZone: true,
  description: true,
  phone: true,
  whatsapp: true,
  logoUrl: true,
  coverUrl: true,
  status: true,
  isActive: true,
  settings: {
    select: {
      primaryColor: true,
      secondaryColor: true,
      fontFamily: true,
      minOrderValue: true,
      estimatedTime: true,
      estimatedTimeMinMinutes: true,
      estimatedTimeMaxMinutes: true,
      extraPrepMinutes: true,
      extraPrepUntil: true,
      deliveryEnabled: true,
      deliveryFeeMode: true,
      deliveryFixedFee: true,
      deliveryBaseFee: true,
      pickupEnabled: true,
      acceptsPix: true,
      acceptsCash: true,
      acceptsCardOnDelivery: true,
      acceptsCardInPerson: true,
      showEstimatedTimeInHero: true,
      showFulfillmentInHero: true,
      showMinOrderValueInHero: true,
      showOpeningHoursInHero: true,
      showFullAddressInStoreInfo: true,
      showRecentPurchasesSection: true,
      showFeaturedProductsSection: true,
    },
  },
  customization: {
    // Contrato público intencionalmente não seleciona draftConfig nem revisões.
    select: {
      publishedConfig: true,
      publishedVersion: true,
      publishedAt: true,
    },
  },
  address: {
    select: {
      street: true,
      number: true,
      complement: true,
      neighborhood: true,
      city: true,
      state: true,
      zipCode: true,
    },
  },
  openingHours: {
    where: { isActive: true },
    orderBy: { dayOfWeek: 'asc' },
    select: {
      dayOfWeek: true,
      openTime: true,
      closeTime: true,
    },
  },
} as const;

const publicPurchaseStoreSelect = {
  id: true,
  tenantId: true,
  name: true,
  slug: true,
  timeZone: true,
  whatsapp: true,
  logoUrl: true,
  settings: {
    select: {
      primaryColor: true,
      secondaryColor: true,
      fontFamily: true,
      minOrderValue: true,
      deliveryEnabled: true,
      pickupEnabled: true,
      deliveryFeeMode: true,
      acceptsPix: true,
      acceptsCash: true,
      acceptsCardOnDelivery: true,
      acceptsCardInPerson: true,
      paymentMode: true,
      schedulingEnabled: true,
      schedulingAllowWhileOpen: true,
    },
  },
  entitlement: { select: { onlinePaymentsEnabled: true } },
  paymentProviderConnections: {
    where: { provider: 'MERCADO_PAGO', status: 'ACTIVE' },
    take: 1,
    select: { id: true },
  },
  customization: {
    select: {
      publishedConfig: true,
      publishedVersion: true,
      publishedAt: true,
    },
  },
  address: {
    select: {
      city: true,
      state: true,
    },
  },
} as const;

/**
 * Dados compartilhados pela moldura das abas públicas. Este contrato não
 * consulta entitlement nem conexões de pagamento; essas leituras pertencem
 * exclusivamente ao checkout, onde a decisão precisa ser autoritativa.
 */
const publicStoreShellSelect = {
  id: true,
  tenantId: true,
  name: true,
  slug: true,
  timeZone: true,
  phone: true,
  whatsapp: true,
  logoUrl: true,
  settings: {
    select: {
      primaryColor: true,
      secondaryColor: true,
      fontFamily: true,
      minOrderValue: true,
      deliveryEnabled: true,
      deliveryFeeMode: true,
      pickupEnabled: true,
      schedulingEnabled: true,
      schedulingAllowWhileOpen: true,
    },
  },
  customization: {
    select: {
      publishedConfig: true,
      publishedVersion: true,
      publishedAt: true,
    },
  },
} as const;

async function getStoreFromDb(slug: string) {
  const db = getDb();
  let store = await db.store.findUnique({
    where: { slug },
    select: publicStoreSelect,
  });

  if (!store) {
    const redirect = await db.storeSlugRedirect.findUnique({
      where: { oldSlug: slug },
      select: { store: { select: publicStoreSelect } },
    });
    store = redirect?.store ?? null;
  }

  if (!store) return null;

  const { customization, address, ...publicStore } = store;
  const publicAddress = address
    ? store.settings?.showFullAddressInStoreInfo
      ? address
      : {
          neighborhood: address.neighborhood,
          city: address.city,
          state: address.state,
        }
    : null;
  const resolvedCustomization = resolvePublicCustomization({
    publishedConfig: customization?.publishedConfig,
    publishedVersion: customization?.publishedVersion,
    publishedAt: customization?.publishedAt,
    legacy: {
      primaryColor: store.settings?.primaryColor,
      secondaryColor: store.settings?.secondaryColor,
      fontFamily: store.settings?.fontFamily,
    },
  });
  const identityAssetIds = [
    resolvedCustomization.config.identity.logoAssetId,
    resolvedCustomization.config.identity.logoDarkAssetId,
    resolvedCustomization.config.identity.coverAssetId,
    resolvedCustomization.config.identity.faviconAssetId,
    resolvedCustomization.config.identity.socialImageAssetId,
  ].filter((id): id is string => Boolean(id));
  const categoryImageAssociations = resolvedCustomization.config.layout.showCategoryImages
    ? resolvedCustomization.config.categoryImages
    : [];
  const referencedAssetIds = [
    ...new Set([
      ...identityAssetIds,
      ...categoryImageAssociations.map((association) => association.assetId),
    ]),
  ];
  const [assets, legacyBanners, primaryDomain] = await Promise.all([
    referencedAssetIds.length > 0
      ? getDb().storeAsset.findMany({
          where: {
            id: { in: referencedAssetIds },
            tenantId: store.tenantId,
            storeId: store.id,
            status: 'ACTIVE',
            deletedAt: null,
          },
          select: {
            id: true,
            assetType: true,
            altText: true,
            width: true,
            height: true,
          },
        })
      : Promise.resolve([]),
    previewMenuEnabled()
      ? []
      : bannerRepo.listPublicStoreBanners(store.tenantId, store.id, new Date()),
    domainRepo.findActivePrimaryStoreDomain(store.tenantId, store.id),
  ]);
  const banners = menuBannerSchemaReady()
    ? legacyBanners.filter((b) => b.destinationType !== 'COUPON')
    : legacyBanners;
  const couponDestinations = [
    ...new Set(
      banners.flatMap((banner) =>
        banner.destinationType === 'COUPON' && banner.destinationValue
          ? [banner.destinationValue]
          : [],
      ),
    ),
  ];
  const bannerCoupons =
    couponDestinations.length > 0
      ? await getDb().coupon.findMany({
          where: {
            tenantId: store.tenantId,
            storeId: store.id,
            OR: [
              { id: { in: couponDestinations } },
              { code: { in: couponDestinations, mode: 'insensitive' } },
            ],
          },
          select: { id: true, code: true },
        })
      : [];
  const couponCodeByDestination = new Map(
    bannerCoupons.flatMap((coupon) => [
      [coupon.id, coupon.code] as const,
      [coupon.code.toUpperCase(), coupon.code] as const,
    ]),
  );
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const resolveAsset = (id: string | null, type: string, width?: number) => {
    if (!id) return null;
    const asset = assetById.get(id);
    return asset?.assetType === type
      ? { id: asset.id, altText: asset.altText, url: storeAssetUrl(asset.id, width) }
      : null;
  };
  const resolveBannerHref = (type: string, value: string | null) => {
    if (!value || type === 'NONE') return null;
    if (type === 'CATEGORY') return `#category-${value}`;
    if (type === 'PRODUCT') return `#product-${value}`;
    if (type === 'COUPON') {
      const code =
        couponCodeByDestination.get(value) ??
        couponCodeByDestination.get(value.toUpperCase()) ??
        value.toUpperCase();
      return `/${store.slug}?coupon=${encodeURIComponent(code)}`;
    }
    return value;
  };
  const publicBanners = banners.map((banner): PublicStorefrontBannerDto => ({
    id: banner.id,
    title: banner.title,
    subtitle: banner.subtitle,
    buttonText: banner.buttonText,
    href: resolveBannerHref(banner.destinationType, banner.destinationValue),
    priority: banner.priority,
    imageAssetId: banner.asset?.id ?? null,
    imageUrl: banner.asset ? storeAssetUrl(banner.asset.id, 1280) : null,
    imageAlt: banner.asset?.altText ?? banner.title,
  }));

  return {
    ...publicStore,
    address: publicAddress,
    customization: {
      ...resolvedCustomization,
      assets: {
        logo: resolveAsset(resolvedCustomization.config.identity.logoAssetId, 'LOGO', 384),
        logoDark: resolveAsset(
          resolvedCustomization.config.identity.logoDarkAssetId,
          'LOGO_DARK',
          384,
        ),
        cover: resolveAsset(resolvedCustomization.config.identity.coverAssetId, 'COVER', 1280),
        favicon: resolveAsset(resolvedCustomization.config.identity.faviconAssetId, 'FAVICON', 96),
        socialImage: resolveAsset(
          resolvedCustomization.config.identity.socialImageAssetId,
          'SOCIAL_IMAGE',
          1280,
        ),
      },
      categoryImages: categoryImageAssociations.flatMap((association) => {
        const asset = assetById.get(association.assetId);
        if (asset?.assetType !== 'CATEGORY_IMAGE') return [];
        return [
          {
            categoryId: association.categoryId,
            image: {
              id: asset.id,
              url: storeAssetUrl(asset.id, 384),
              altText: asset.altText,
              width: asset.width,
              height: asset.height,
            },
          },
        ];
      }),
      banners: publicBanners,
      primaryDomain,
    },
  };
}

async function getPublicStoreSnapshotBySlugForRequest(slug: string) {
  return unstable_cache(
    () => getStoreFromDb(slug),
    [
      'public-store',
      slug,
      previewMenuEnabled() ? 'menu' : menuBannerSchemaReady() ? 'transition' : 'legacy',
    ],
    {
      revalidate: PUBLIC_CACHE_SECONDS,
      tags: [CACHE_TAGS.storeSlug(slug)],
    },
  )();
}

/**
 * Snapshot público e cacheável da loja, sem disponibilidade. Use nas rotas
 * estáticas (ISR), que avaliam aberto/fechado no cliente a partir de
 * `getPublicStoreAvailabilityInput`.
 */
export const getPublicStoreSnapshotBySlug = cache(getPublicStoreSnapshotBySlugForRequest);

/**
 * Entradas de disponibilidade cacheadas com as mesmas tags que as ações do
 * painel invalidam via `updateTag` (status manual, pausa, horários, exceções,
 * catálogo e entrega, que alimentam a prontidão). Expiração por tempo cobre
 * mudanças sem tag, como suspensão do estabelecimento.
 */
export async function getPublicStoreAvailabilityInput(store: {
  id: string;
  tenantId: string;
  slug: string;
}) {
  return unstable_cache(
    async () => {
      const generatedAt = Date.now();
      const input = await getPublicStoreAvailabilityInputForTenant(store.tenantId, store.id, {
        now: new Date(generatedAt),
      });
      // `generatedAt` acompanha o dado cacheado: o cliente confirma no servidor
      // quando o snapshot já tem certa idade.
      return { input, generatedAt };
    },
    ['public-store-availability-input', store.id, store.tenantId],
    {
      revalidate: PUBLIC_CACHE_SECONDS,
      tags: [
        CACHE_TAGS.storeSlug(store.slug),
        CACHE_TAGS.store(store.id),
        CACHE_TAGS.hours(store.id),
        CACHE_TAGS.catalog(store.id),
        CACHE_TAGS.delivery(store.id),
        CACHE_TAGS.paymentMethods(store.id),
      ],
    },
  )();
}

/** Busca os dados públicos da loja e somente sua personalização publicada. */
async function getPublicStoreBySlugForRequest(slug: string) {
  const store = await getPublicStoreSnapshotBySlug(slug);
  if (!store) return null;

  // O snapshot visual pode ser cacheado; disponibilidade depende do relógio e
  // precisa ser recalculada a cada request.
  const availability = await getEffectiveStoreAvailabilityForTenant(store.tenantId, store.id);
  return { ...store, availability };
}

interface PublicStorefrontSitemapEntry {
  slug: string;
  lastModified: Date;
}

async function getPublicStorefrontSitemapEntriesFromDb(): Promise<PublicStorefrontSitemapEntry[]> {
  const stores = await getDb().store.findMany({
    where: {
      isActive: true,
      tenant: { status: { in: [...PUBLIC_TENANT_STATUSES] } },
    },
    orderBy: { slug: 'asc' },
    select: {
      slug: true,
      updatedAt: true,
      settings: {
        select: {
          primaryColor: true,
          secondaryColor: true,
          fontFamily: true,
        },
      },
      customization: {
        select: {
          publishedConfig: true,
          publishedAt: true,
        },
      },
      categories: {
        orderBy: { updatedAt: 'desc' },
        take: 1,
        select: { updatedAt: true },
      },
      products: {
        orderBy: { updatedAt: 'desc' },
        take: 1,
        select: { updatedAt: true },
      },
    },
  });

  return stores.flatMap((store) => {
    const config = resolvePublicCustomization({
      publishedConfig: store.customization?.publishedConfig,
      publishedAt: store.customization?.publishedAt,
      legacy: {
        primaryColor: store.settings?.primaryColor,
        secondaryColor: store.settings?.secondaryColor,
        fontFamily: store.settings?.fontFamily,
      },
    });
    if (!config.config.seo.indexable) return [];

    const catalogUpdatedAt = [
      store.updatedAt,
      store.customization?.publishedAt,
      store.categories[0]?.updatedAt,
      store.products[0]?.updatedAt,
    ].filter((value): value is Date => value instanceof Date);
    const lastModified = catalogUpdatedAt.reduce(
      (latest, current) => (current > latest ? current : latest),
      new Date(0),
    );

    return [{ slug: store.slug, lastModified }];
  });
}

export async function getPublicStorefrontSitemapEntries() {
  return unstable_cache(getPublicStorefrontSitemapEntriesFromDb, ['public-storefront-sitemap'], {
    revalidate: 300,
  })();
}

/**
 * Deduplica layout, metadata e page somente dentro do request RSC atual.
 * O snapshot visual continua com cache persistente, enquanto a disponibilidade
 * é recalculada em cada novo request.
 */
export const getPublicStoreBySlug = cache(getPublicStoreBySlugForRequest);

async function getStoreShellFromDb(slug: string) {
  const db = getDb();
  let store = await db.store.findUnique({
    where: { slug },
    select: publicStoreShellSelect,
  });

  if (!store) {
    const redirect = await db.storeSlugRedirect.findUnique({
      where: { oldSlug: slug },
      select: { store: { select: publicStoreShellSelect } },
    });
    store = redirect?.store ?? null;
  }

  if (!store) return null;

  const resolvedCustomization = resolvePublicCustomization({
    publishedConfig: store.customization?.publishedConfig,
    publishedVersion: store.customization?.publishedVersion,
    publishedAt: store.customization?.publishedAt,
    legacy: {
      primaryColor: store.settings?.primaryColor,
      secondaryColor: store.settings?.secondaryColor,
      fontFamily: store.settings?.fontFamily,
    },
  });
  const logoAssetId = resolvedCustomization.config.identity.logoAssetId;
  const logoAsset = logoAssetId
    ? await db.storeAsset.findFirst({
        where: {
          id: logoAssetId,
          tenantId: store.tenantId,
          storeId: store.id,
          assetType: 'LOGO',
          status: 'ACTIVE',
          deletedAt: null,
        },
        select: { id: true },
      })
    : null;

  return {
    id: store.id,
    tenantId: store.tenantId,
    name: store.name,
    slug: store.slug,
    timeZone: store.timeZone,
    phone: store.phone,
    whatsapp: store.whatsapp,
    logoUrl: store.logoUrl,
    settings: store.settings
      ? {
          minOrderValue: store.settings.minOrderValue,
          deliveryEnabled: store.settings.deliveryEnabled,
          deliveryFeeMode: store.settings.deliveryFeeMode,
          pickupEnabled: store.settings.pickupEnabled,
          schedulingEnabled: store.settings.schedulingEnabled,
          schedulingAllowWhileOpen: store.settings.schedulingAllowWhileOpen,
        }
      : null,
    customization: {
      publishedVersion: resolvedCustomization.publishedVersion,
      source: resolvedCustomization.source,
      config: resolvedCustomization.config,
      assets: {
        logo: logoAsset
          ? {
              id: logoAsset.id,
              url: storeAssetUrl(logoAsset.id, 384),
            }
          : null,
      },
    },
  };
}

async function getPublicStoreShellBySlugForRequest(slug: string) {
  return unstable_cache(() => getStoreShellFromDb(slug), ['public-store-shell-v2', slug], {
    revalidate: PUBLIC_CACHE_SECONDS,
    tags: [CACHE_TAGS.storeSlug(slug)],
  })();
}

/** Snapshot mínimo e cacheável da moldura persistente das abas. */
export const getPublicStoreShellBySlug = cache(getPublicStoreShellBySlugForRequest);

async function getPublicCartStoreBySlugForRequest(slug: string) {
  const store = await getPublicStoreShellBySlugForRequest(slug);
  if (!store) return null;

  const availability = await getEffectiveStoreAvailabilityForTenant(store.tenantId, store.id);
  const scheduling = await resolvePublicScheduling(store, availability);
  return { ...store, availability, scheduling };
}

/**
 * Snapshot leve do carrinho. Mantém disponibilidade dinâmica sem carregar
 * credenciais ou configuração do provedor de pagamento.
 */
export const getPublicCartStoreBySlug = cache(getPublicCartStoreBySlugForRequest);

async function getPurchaseStoreFromDb(slug: string) {
  const db = getDb();
  let store = await db.store.findUnique({
    where: { slug },
    select: publicPurchaseStoreSelect,
  });

  if (!store) {
    const redirect = await db.storeSlugRedirect.findUnique({
      where: { oldSlug: slug },
      select: { store: { select: publicPurchaseStoreSelect } },
    });
    store = redirect?.store ?? null;
  }

  if (!store) return null;

  const resolvedCustomization = resolvePublicCustomization({
    publishedConfig: store.customization?.publishedConfig,
    publishedVersion: store.customization?.publishedVersion,
    publishedAt: store.customization?.publishedAt,
    legacy: {
      primaryColor: store.settings?.primaryColor,
      secondaryColor: store.settings?.secondaryColor,
      fontFamily: store.settings?.fontFamily,
    },
  });
  const logoAssetId = resolvedCustomization.config.identity.logoAssetId;
  const logoAsset = logoAssetId
    ? await db.storeAsset.findFirst({
        where: {
          id: logoAssetId,
          tenantId: store.tenantId,
          storeId: store.id,
          assetType: 'LOGO',
          status: 'ACTIVE',
          deletedAt: null,
        },
        select: { id: true },
      })
    : null;

  const paymentMode = store.settings?.paymentMode ?? 'MANUAL';
  const publicSettings = store.settings
    ? {
        primaryColor: store.settings.primaryColor,
        secondaryColor: store.settings.secondaryColor,
        fontFamily: store.settings.fontFamily,
        minOrderValue: store.settings.minOrderValue,
        deliveryEnabled: store.settings.deliveryEnabled,
        deliveryFeeMode: store.settings.deliveryFeeMode,
        pickupEnabled: store.settings.pickupEnabled,
        acceptsPix: store.settings.acceptsPix,
        acceptsCash: store.settings.acceptsCash,
        acceptsCardOnDelivery: store.settings.acceptsCardOnDelivery,
        acceptsCardInPerson: store.settings.acceptsCardInPerson,
        schedulingEnabled: store.settings.schedulingEnabled,
        schedulingAllowWhileOpen: store.settings.schedulingAllowWhileOpen,
      }
    : null;
  const onlinePayment =
    isMercadoPagoEnabled() &&
    isMercadoPagoOrdersCredentialReady() &&
    store.entitlement?.onlinePaymentsEnabled === true &&
    paymentMode === 'ONLINE' &&
    store.paymentProviderConnections.length > 0;
  const manualMethods = publicSettings
    ? [
        publicSettings.acceptsPix ? ('PIX' as const) : null,
        publicSettings.acceptsCash ? ('CASH' as const) : null,
        publicSettings.acceptsCardOnDelivery ? ('CARD_ON_DELIVERY' as const) : null,
      ].filter((method): method is 'PIX' | 'CASH' | 'CARD_ON_DELIVERY' => method !== null)
    : [];

  return {
    id: store.id,
    tenantId: store.tenantId,
    name: store.name,
    slug: store.slug,
    timeZone: store.timeZone,
    whatsapp: store.whatsapp,
    logoUrl: store.logoUrl,
    settings: publicSettings,
    paymentConfig: {
      methods: onlinePayment
        ? [
            {
              method: 'PIX' as const,
              processing: 'ONLINE' as const,
              provider: 'MERCADO_PAGO' as const,
              requiresEmail: true as const,
              environment:
                process.env.APP_ENV === 'production'
                  ? ('PRODUCTION' as const)
                  : ('SANDBOX' as const),
              publicKey: getMercadoPagoPublicKey(),
            },
            ...manualMethods
              .filter((method) => method !== 'PIX')
              .map((method) => ({ method, processing: 'MANUAL' as const })),
          ]
        : manualMethods.map((method) => ({ method, processing: 'MANUAL' as const })),
    },
    address: store.address,
    customization: {
      assets: {
        logo: logoAsset
          ? {
              id: logoAsset.id,
              url: storeAssetUrl(logoAsset.id, 384),
            }
          : null,
      },
    },
  };
}

async function getPublicPurchaseStoreBySlugForRequest(slug: string) {
  // A conexão do provedor pode mudar por OAuth, refresh ou webhook sem passar
  // por uma action da loja. Esta leitura permanece dinâmica para que a forma
  // anunciada no checkout seja sempre a mesma que o servidor aceitará.
  // A moldura cacheada já tem o id da loja: o horário é lido junto, não depois.
  const shell = await getPublicStoreShellBySlug(slug);
  const [store, shellAvailability] = await Promise.all([
    getPurchaseStoreFromDb(slug),
    shell ? getEffectiveStoreAvailabilityForTenant(shell.tenantId, shell.id) : null,
  ]);
  if (!store) return null;

  const availability =
    shellAvailability && shell?.id === store.id
      ? shellAvailability
      : await getEffectiveStoreAvailabilityForTenant(store.tenantId, store.id);
  const scheduling = await resolvePublicScheduling(store, availability);
  return { ...store, availability, scheduling };
}

/**
 * Snapshot público mínimo para carrinho e checkout. Evita carregar banners,
 * domínios, cupons promocionais e assets que não participam do fluxo de compra.
 */
export const getPublicPurchaseStoreBySlug = cache(getPublicPurchaseStoreBySlugForRequest);

async function getPublicStoreScopeFromDb(slug: string) {
  const select = { id: true, tenantId: true, slug: true } as const;
  const store = await getDb().store.findUnique({
    where: { slug },
    select,
  });
  if (store) return store;

  const redirect = await getDb().storeSlugRedirect.findUnique({
    where: { oldSlug: slug },
    select: { store: { select } },
  });
  return redirect?.store ?? null;
}

export async function getPublicStoreScopeBySlug(slug: string) {
  return unstable_cache(() => getPublicStoreScopeFromDb(slug), ['public-store-scope', slug], {
    revalidate: PUBLIC_CACHE_SECONDS,
    tags: [CACHE_TAGS.storeSlug(slug)],
  })();
}

export async function getCanonicalPublicStoreSlug(slug: string) {
  const current = await getDb().store.findUnique({
    where: { slug },
    select: { slug: true },
  });
  if (current) return current.slug;

  const redirect = await getDb().storeSlugRedirect.findUnique({
    where: { oldSlug: slug },
    select: { store: { select: { slug: true } } },
  });
  return redirect?.store.slug ?? null;
}

const BEST_SELLER_WINDOW_DAYS = 30;
const BEST_SELLER_LIMIT = 3;
/** Um selo a cada tantos produtos disponíveis: selo demais deixa de destacar. */
const PRODUCTS_PER_BEST_SELLER = 6;
/** Abaixo disso não há "mais pedido" de verdade, só ruído de poucas vendas. */
const BEST_SELLER_MIN_QUANTITY = 5;
const NEW_PRODUCT_DAYS = 21;

/**
 * Selos do cardápio: "Mais pedido" para os campeões de venda recentes e "Novo"
 * para cadastros recentes. Numa loja recém-criada todo produto é novo, então o
 * selo "Novo" só aparece quando a loja já tem produtos mais antigos.
 *
 * "Mais pedido" fica raro de propósito: só produto disponível, no máximo um por
 * categoria e um a cada PRODUCTS_PER_BEST_SELLER produtos (até BEST_SELLER_LIMIT).
 */
async function getProductHighlights(
  storeId: string,
  tenantId: string,
  products: { id: string; categoryId: string; isSoldOut: boolean; createdAt?: Date | null }[],
): Promise<Map<string, 'BEST_SELLER' | 'NEW'>> {
  const highlights = new Map<string, 'BEST_SELLER' | 'NEW'>();
  if (products.length === 0) return highlights;
  const now = Date.now();

  try {
    const sales = await getDb().orderItem.groupBy({
      by: ['productId'],
      where: {
        productId: { in: products.map((product) => product.id) },
        order: {
          tenantId,
          storeId,
          status: { not: 'CANCELLED' },
          createdAt: { gte: new Date(now - BEST_SELLER_WINDOW_DAYS * 86_400_000) },
        },
      },
      _sum: { quantity: true },
    });
    const productById = new Map(products.map((product) => [product.id, product]));
    const availableCount = products.filter((product) => !product.isSoldOut).length;
    const limit = Math.min(
      BEST_SELLER_LIMIT,
      Math.max(1, Math.floor(availableCount / PRODUCTS_PER_BEST_SELLER)),
    );
    const usedCategories = new Set<string>();
    for (const row of sales
      .map((sale) => ({ productId: sale.productId, quantity: sale._sum.quantity ?? 0 }))
      .filter((sale) => sale.quantity >= BEST_SELLER_MIN_QUANTITY)
      .sort((a, b) => b.quantity - a.quantity || a.productId.localeCompare(b.productId))) {
      if (highlights.size >= limit) break;
      const product = productById.get(row.productId);
      if (!product || product.isSoldOut || usedCategories.has(product.categoryId)) continue;
      usedCategories.add(product.categoryId);
      highlights.set(row.productId, 'BEST_SELLER');
    }
  } catch (error) {
    // Selo é enfeite: sem ele o cardápio continua funcionando.
    console.warn('[public-catalog] não foi possível calcular os mais pedidos', error);
  }

  const newSince = now - NEW_PRODUCT_DAYS * 86_400_000;
  const createdAt = (product: { createdAt?: Date | null }) =>
    product.createdAt instanceof Date ? product.createdAt.getTime() : null;
  const hasOlderProducts = products.some((product) => {
    const time = createdAt(product);
    return time !== null && time < newSince;
  });
  if (hasOlderProducts) {
    for (const product of products) {
      const time = createdAt(product);
      if (time !== null && time >= newSince && !highlights.has(product.id)) {
        highlights.set(product.id, 'NEW');
      }
    }
  }
  return highlights;
}

type CachedCatalogCategory = Omit<PublicStorefrontCategoryDto, 'image'> &
  CategorySchedule & { ownImage: PublicStorefrontCategoryImageDto | null };

async function getCatalogFromDb(
  storeId: string,
  tenantId: string,
): Promise<CachedCatalogCategory[]> {
  const categories = await getDb().category.findMany({
    where: { storeId, tenantId, isActive: true, archivedAt: null },
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      name: true,
      description: true,
      availableWeekdays: true,
      availableStartMinute: true,
      availableEndMinuteExclusive: true,
      imageAsset: {
        select: {
          id: true,
          altText: true,
          width: true,
          height: true,
          status: true,
          storeId: true,
        },
      },
      products: {
        where: {
          tenantId,
          storeId,
          isAvailable: true,
          archivedAt: null,
        },
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          name: true,
          description: true,
          imageUrl: true,
          imageAssetId: true,
          basePrice: true,
          isFeatured: true,
          isSoldOut: true,
          tags: true,
          servesPeople: true,
          createdAt: true,
          optionGroups: {
            where: { isActive: true, archivedAt: null },
            select: {
              id: true,
              isRequired: true,
              isMultiple: true,
              minSelections: true,
              maxSelections: true,
              pricingMode: true,
              kind: true,
              _count: { select: { options: { where: { isAvailable: true, archivedAt: null } } } },
              // Preços só dos sabores e tamanhos obrigatórios, para o "a partir de".
              options: {
                where: {
                  isAvailable: true,
                  archivedAt: null,
                  group: {
                    isRequired: true,
                    OR: [{ pricingMode: { not: 'SUM' } }, { kind: 'SIZE' }],
                  },
                },
                select: {
                  id: true,
                  price: true,
                  maxFlavors: true,
                  sizePrices: { select: { sizeOptionId: true, price: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  const highlights = await getProductHighlights(
    storeId,
    tenantId,
    categories.flatMap((category) =>
      category.products.map((product) => ({
        id: product.id,
        categoryId: category.id,
        isSoldOut: product.isSoldOut,
        createdAt: product.createdAt,
      })),
    ),
  );

  return categories
    .filter((category) => category.products.length > 0)
    .map(({ imageAsset, ...category }) => ({
      ...category,
      ownImage:
        imageAsset && imageAsset.status === 'ACTIVE' && imageAsset.storeId === storeId
          ? {
              id: imageAsset.id,
              url: storeAssetUrl(imageAsset.id, 384),
              altText: imageAsset.altText,
              width: imageAsset.width,
              height: imageAsset.height,
            }
          : null,
      // createdAt só serve para o selo "Novo"; não vai para o cliente.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      products: category.products.map(({ optionGroups, createdAt, ...product }) => ({
        ...product,
        highlight: highlights.get(product.id) ?? null,
        // Sem a contagem (dados parciais), abre os detalhes por segurança.
        requiresConfiguration: optionGroups
          ? optionGroups.some((group) => group._count.options > 0)
          : true,
        startingPrice: optionGroups
          ? product.basePrice + minimumRequiredOptionsCharge(optionGroups)
          : product.basePrice,
        imageUrl: product.imageAssetId
          ? storeAssetUrl(product.imageAssetId, 384)
          : product.imageUrl,
      })),
    }));
}

async function getPublicProductDetailFromDb(storeId: string, tenantId: string, productId: string) {
  const product = await getDb().product.findFirst({
    where: {
      id: productId,
      tenantId,
      storeId,
      isAvailable: true,
      archivedAt: null,
      category: {
        tenantId,
        storeId,
        isActive: true,
        archivedAt: null,
      },
    },
    select: {
      id: true,
      name: true,
      description: true,
      imageUrl: true,
      imageAssetId: true,
      basePrice: true,
      isFeatured: true,
      isSoldOut: true,
      allowNotes: true,
      tags: true,
      servesPeople: true,
      optionGroups: {
        where: { isActive: true, archivedAt: null },
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          title: true,
          description: true,
          isRequired: true,
          isMultiple: true,
          minSelections: true,
          maxSelections: true,
          pricingMode: true,
          kind: true,
          options: {
            where: { isAvailable: true, archivedAt: null },
            orderBy: { sortOrder: 'asc' },
            select: {
              id: true,
              name: true,
              price: true,
              description: true,
              imageAssetId: true,
              maxFlavors: true,
              unavailableUntil: true,
              sizePrices: { select: { sizeOptionId: true, price: true } },
            },
          },
        },
      },
    },
  });

  if (!product) return null;
  return {
    ...product,
    optionGroups: product.optionGroups.map((group) => ({
      ...group,
      options: group.options.map(({ imageAssetId, ...option }) => ({
        ...option,
        imageUrl: imageAssetId ? storeAssetUrl(imageAssetId, 192) : null,
      })),
    })),
    imageUrl: product.imageAssetId ? storeAssetUrl(product.imageAssetId, 768) : product.imageUrl,
  };
}

export async function getPublicProductDetail(
  storeId: string,
  tenantId: string,
  productId: string,
): Promise<PublicStorefrontProductDetailDto | null> {
  const product = await unstable_cache(
    () => getPublicProductDetailFromDb(storeId, tenantId, productId),
    // v3: opções trazem a data de volta de quem acabou hoje.
    ['public-product-detail-v3', storeId, tenantId, productId],
    {
      revalidate: PUBLIC_CACHE_SECONDS,
      tags: [CACHE_TAGS.catalog(storeId)],
    },
  )();
  if (!product) return null;
  const now = new Date();
  return {
    ...product,
    isSoldOut: product.isSoldOut || isBlockedByStock(product.optionGroups, now),
    optionGroups: withoutOutOfStock(product.optionGroups, now).map((group) => ({
      ...group,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      options: group.options.map(({ unavailableUntil, ...option }) => option),
    })),
  };
}

async function getPublicCartRecommendationCandidatesFromDb(
  storeId: string,
  tenantId: string,
): Promise<RankedCartRecommendation[]> {
  const categories = await getDb().category.findMany({
    where: {
      tenantId,
      storeId,
      isActive: true,
      archivedAt: null,
    },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      name: true,
      sortOrder: true,
      products: {
        where: {
          tenantId,
          storeId,
          isAvailable: true,
          isSoldOut: false,
          archivedAt: null,
          basePrice: { gt: 0 },
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          imageUrl: true,
          imageAssetId: true,
          basePrice: true,
          isAvailable: true,
          isFeatured: true,
          sortOrder: true,
          optionGroups: {
            where: { isActive: true, archivedAt: null },
            select: {
              isRequired: true,
              minSelections: true,
              _count: {
                select: {
                  options: { where: { isAvailable: true, archivedAt: null } },
                },
              },
            },
          },
        },
      },
    },
  });

  return categories.flatMap((category) =>
    category.products.flatMap((product) => {
      const hasImpossibleRequiredGroup = product.optionGroups.some(
        (group) => group.isRequired && group._count.options < group.minSelections,
      );
      if (hasImpossibleRequiredGroup) return [];

      return [
        {
          id: product.id,
          name: product.name,
          basePrice: product.basePrice,
          imageUrl: product.imageAssetId
            ? storeAssetUrl(product.imageAssetId, 256)
            : product.imageUrl,
          imageAssetId: product.imageAssetId,
          category: { id: category.id, name: category.name },
          isAvailable: product.isAvailable,
          isFeatured: product.isFeatured,
          requiresConfiguration: product.optionGroups.some((group) => group._count.options > 0),
          categorySortOrder: category.sortOrder,
          productSortOrder: product.sortOrder,
        },
      ];
    }),
  );
}

/**
 * Pool interno, compacto e cacheado. A rota pública reduz este conjunto para
 * no máximo oito itens depois de excluir os produtos presentes no carrinho.
 */
export async function getPublicCartRecommendationCandidates(storeId: string, tenantId: string) {
  const [candidates, stock] = await Promise.all([
    unstable_cache(
      () => getPublicCartRecommendationCandidatesFromDb(storeId, tenantId),
      ['public-cart-recommendations', storeId, tenantId],
      {
        revalidate: PUBLIC_CACHE_SECONDS,
        tags: [CACHE_TAGS.catalog(storeId)],
      },
    )(),
    getStoreStockEffect(storeId, tenantId),
  ]);
  return candidates
    .filter((candidate) => !stock.blocked.has(candidate.id))
    .map((candidate) => ({
      ...candidate,
      requiresConfiguration:
        stock.configurable.get(candidate.id) ?? candidate.requiresConfiguration,
    }));
}

async function getPublicCatalogForRequest(
  storeId: string,
  tenantId: string,
  categoryImages: {
    categoryId: string;
    image: PublicStorefrontCategoryImageDto;
  }[] = [],
  timeZone?: string,
): Promise<PublicStorefrontCategoryDto[]> {
  const [catalog, stock] = await Promise.all([
    unstable_cache(
      () => getCatalogFromDb(storeId, tenantId),
      // v4: categorias com horário e foto própria; produtos com etiquetas.
      ['public-catalog-v4', storeId, tenantId],
      {
        revalidate: PUBLIC_CACHE_SECONDS,
        tags: [CACHE_TAGS.catalog(storeId)],
      },
    )(),
    getStoreStockEffect(storeId, tenantId),
  ]);
  const imageByCategoryId = new Map(
    categoryImages.map((association) => [association.categoryId, association.image]),
  );
  const now = new Date();
  return (
    catalog
      // Fora do horário da categoria (ex.: café da manhã), ela some do cardápio.
      .filter((category) => !timeZone || isCategoryAvailableAt(category, timeZone, now))
      .map(
        ({
          ownImage,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          availableWeekdays,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          availableStartMinute,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          availableEndMinuteExclusive,
          ...category
        }) => ({
          ...category,
          products: category.products.map((product) =>
            stock.configurable.has(product.id)
              ? {
                  ...product,
                  isSoldOut: product.isSoldOut || stock.blocked.has(product.id),
                  requiresConfiguration: stock.configurable.get(product.id),
                }
              : product,
          ),
          image: ownImage ?? imageByCategoryId.get(category.id) ?? null,
        }),
      )
  );
}

/**
 * Deduplica catálogo dentro do request RSC atual. O cache persistente do Next.js
 * continua aplicado, mas o wrapper `cache` evita execuções duplicadas quando o
 * catálogo é consultado mais de uma vez no mesmo request (metadata, page, etc.).
 */
export const getPublicCatalog = cache(getPublicCatalogForRequest);

export { getPublicOffers } from '@/server/queries/public-offers';

async function getDeliveryZonesFromDb(storeId: string): Promise<PublicDeliveryZoneDto[]> {
  return getDb().deliveryZone.findMany({
    where: {
      storeId,
      isActive: true,
      postalRanges: {
        some: { isActive: true },
      },
    },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      name: true,
      fee: true,
      estimatedTime: true,
      minOrderValue: true,
    },
  });
}

export async function getPublicDeliveryZones(storeId: string): Promise<PublicDeliveryZoneDto[]> {
  return unstable_cache(() => getDeliveryZonesFromDb(storeId), ['public-delivery-zones', storeId], {
    revalidate: PUBLIC_CACHE_SECONDS,
    tags: [CACHE_TAGS.delivery(storeId)],
  })();
}
