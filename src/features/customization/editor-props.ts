import 'server-only';

import type { ComponentProps } from 'react';

import type { CustomizationEditor } from '@/components/admin/customization-editor';
import { getMercadoPagoOperationalReadiness } from '@/lib/mercado-pago/config';
import { getEntitlementEnvironmentAvailability } from '@/server/services/entitlement-availability';
import type { getAdminCustomizationData } from '@/server/services/store-customization.service';

type EditorProps = ComponentProps<typeof CustomizationEditor>;
type CustomizationData = Awaited<ReturnType<typeof getAdminCustomizationData>>;

/** Converte os dados do serviço nas props serializáveis do editor (admin e painel da loja). */
export function toCustomizationEditorProps(
  tenantId: string,
  storeId: string,
  data: CustomizationData,
): Omit<EditorProps, 'mode'> & { key: string } {
  const { store, customization, revisions, assets, banners, domains, entitlement, destinations } =
    data;

  return {
    key: `${customization.draftVersion}-${customization.publishedVersion}`,
    tenantId,
    storeId,
    storeSlug: store.slug,
    storeTimeZone: data.storeTimeZone,
    storeName: store.name,
    storeStatus: store.status,
    displaySettings: {
      showEstimatedTimeInHero: store.settings?.showEstimatedTimeInHero ?? true,
      showFulfillmentInHero: store.settings?.showFulfillmentInHero ?? false,
      showMinOrderValueInHero: store.settings?.showMinOrderValueInHero ?? true,
      showOpeningHoursInHero: store.settings?.showOpeningHoursInHero ?? false,
    },
    initialConfig: customization.effectiveConfig,
    initialPublishedConfig: customization.publishedConfig,
    initialDraftVersion: customization.draftVersion,
    initialPublishedVersion: customization.publishedVersion,
    initialHasDraft: customization.hasDraft,
    publishedAt: customization.publishedAt?.toISOString() ?? null,
    revisions: revisions.map((revision) => ({
      id: revision.id,
      version: revision.version,
      reason: revision.reason,
      origin: revision.origin,
      publishedAt: revision.publishedAt.toISOString(),
      actor: revision.actor ? { name: revision.actor.name, email: revision.actor.email } : null,
    })),
    initialAssets: assets.map((asset) => ({
      ...asset,
      createdAt: asset.createdAt.toISOString(),
      deletedAt: asset.deletedAt?.toISOString() ?? null,
    })),
    initialBanners: banners.map((banner) => ({
      ...banner,
      startsAt: banner.startsAt?.toISOString() ?? null,
      endsAt: banner.endsAt?.toISOString() ?? null,
      createdAt: banner.createdAt.toISOString(),
      updatedAt: banner.updatedAt.toISOString(),
    })),
    initialDomains: domains.map((domain) => ({
      ...domain,
      verifiedAt: domain.verifiedAt?.toISOString() ?? null,
      createdAt: domain.createdAt.toISOString(),
      updatedAt: domain.updatedAt.toISOString(),
    })),
    initialEntitlement: entitlement,
    mercadoPagoReadiness: getMercadoPagoOperationalReadiness(),
    entitlementAvailability: getEntitlementEnvironmentAvailability(),
    destinations,
  };
}
