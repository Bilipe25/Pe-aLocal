import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';

import { storefrontDeliveryOffer } from '@/domain/delivery/storefront-offer';
import type { StorefrontLoyaltyProgress } from '@/components/storefront/storefront-benefits-card';
import {
  type StorefrontAccountState,
  StorefrontMore,
} from '@/components/storefront/storefront-more';
import { StorefrontLiveRefresh } from '@/components/storefront/storefront-live-refresh';
import { currentPrepRange, formatPrepRange, toPrepTime } from '@/domain/orders/prep-time';
import { evaluateEffectiveStoreAvailability } from '@/features/stores/availability';
import { buildStoreWeek, storeStatusSummary } from '@/features/stores/week-schedule';
import { loyaltyEarningNote, loyaltyRewardLabel } from '@/features/storefront/benefits';
import { getStorefrontCanonicalUrl } from '@/lib/storefront/urls';
import { getPublicStoreCoupons } from '@/server/queries/public-coupons';
import {
  getPublicDeliveryZones,
  getPublicStoreAvailabilityInput,
  getPublicStoreSnapshotBySlug,
} from '@/server/queries/public-store';
import { getStorefrontStamp } from '@/server/queries/storefront-stamp';
import { AuthenticationError, NotFoundError } from '@/server/errors';
import { isConsumerVerificationReady } from '@/server/consumer-verification/provider';
import {
  CONSUMER_SESSION_COOKIE,
  getConsumerStoreScope,
  requireConsumerForStore,
} from '@/server/services/consumer-auth.service';
import { getConsumerLoyaltySummaryState } from '@/server/services/loyalty.service';

export const dynamic = 'force-dynamic';

interface MorePageProps {
  params: Promise<{ storeSlug: string }>;
}

export const metadata: Metadata = {
  title: 'Loja',
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nocache: true,
  },
};

/**
 * Identidade de quem entrou na conta, conferida no servidor pela sessão. Um
 * aparelho lembrado ou um telefone digitado não valem: sem sessão, `null`.
 */
async function getVerifiedIdentityId(storeSlug: string) {
  const sessionToken = (await cookies()).get(CONSUMER_SESSION_COOKIE)?.value;
  if (!sessionToken) return null;

  try {
    const { consumer } = await requireConsumerForStore({ storeSlug, sessionToken });
    return consumer.identityId;
  } catch (error) {
    if (error instanceof AuthenticationError || error instanceof NotFoundError) return null;
    throw error;
  }
}

async function getLoyaltyProgress(
  store: { id: string; tenantId: string; timeZone: string },
  consumerIdentityId: string | null,
): Promise<StorefrontLoyaltyProgress | null> {
  // Fidelidade é dado pessoal: só para quem entrou.
  if (!consumerIdentityId) return null;
  const state = await getConsumerLoyaltySummaryState({
    tenantId: store.tenantId,
    storeId: store.id,
    consumerIdentityId,
  });
  if (!state) return null;
  const promise = state.cycle ?? state.program;
  return {
    paused: state.paused,
    cycle: promise
      ? {
          progress: state.cycle?.progress ?? 0,
          requiredOrders: promise.requiredOrders,
          rewardLabel: loyaltyRewardLabel(promise),
          earningNote: loyaltyEarningNote(promise.minimumEarningValue),
        }
      : null,
    availableRewards: state.availableRewards,
    nearestExpiryLabel: state.nearestExpiry
      ? new Intl.DateTimeFormat('pt-BR', {
          day: 'numeric',
          month: 'short',
          timeZone: store.timeZone,
        }).format(state.nearestExpiry)
      : null,
  };
}

async function getAccountState(
  storeSlug: string,
  identityId: Promise<string | null>,
): Promise<StorefrontAccountState> {
  if (await identityId) return 'verified';
  // "Entrar" só aparece quando a entrada funciona de verdade.
  if (!isConsumerVerificationReady()) return null;
  const scope = await getConsumerStoreScope(storeSlug);
  return scope?.entitlement?.consumerIdentityEnabled ? 'available' : null;
}

export default async function MorePage({ params }: MorePageProps) {
  const { storeSlug } = await params;
  const store = await getPublicStoreSnapshotBySlug(storeSlug);

  if (!store) notFound();
  if (store.slug !== storeSlug) redirect(`/${store.slug}/mais`);

  const identityId = getVerifiedIdentityId(store.slug);
  const loyalty = identityId.then((id) => getLoyaltyProgress(store, id));
  const account = getAccountState(store.slug, identityId);
  const availability = getPublicStoreAvailabilityInput(store);
  const coupons = availability.then(({ input }) =>
    getPublicStoreCoupons({
      schedule: input,
      id: store.id,
      tenantId: store.tenantId,
      timeZone: store.timeZone,
      banners: store.customization.banners,
    }),
  );
  // Leituras em cache, as mesmas do cardápio; aberta ou fechada é calculada agora.
  const [deliveryZones, { input: schedule }, stamp] = await Promise.all([
    store.settings?.deliveryEnabled ? getPublicDeliveryZones(store.id) : [],
    availability,
    getStorefrontStamp(store),
  ]);
  const { deliveryEnabled, minDeliveryFee } = storefrontDeliveryOffer(
    store.settings,
    deliveryZones,
  );
  const { config, assets, primaryDomain } = store.customization;
  const now = new Date();

  return (
    <>
      <StorefrontLiveRefresh storeSlug={store.slug} stamp={stamp} />
      <StorefrontMore
        storeId={store.id}
        storeSlug={store.slug}
        storeName={store.name}
        about={config.identity.aboutText || store.description || config.identity.slogan || null}
        logoUrl={assets.logo?.url ?? store.logoUrl}
        logoAssetId={assets.logo?.id ?? null}
        coverUrl={config.layout.showCover ? (assets.cover?.url ?? store.coverUrl) : null}
        coverAssetId={config.layout.showCover ? (assets.cover?.id ?? null) : null}
        shareUrl={getStorefrontCanonicalUrl({
          slug: store.slug,
          canonicalUrl: config.seo.canonicalUrl,
          primaryDomainHostname: primaryDomain?.hostname,
        })}
        phone={store.phone}
        whatsapp={store.whatsapp}
        status={storeStatusSummary(
          evaluateEffectiveStoreAvailability(schedule, now),
          schedule.timeZone,
          now,
        )}
        week={buildStoreWeek(schedule, now)}
        estimatedTime={
          store.settings ? formatPrepRange(currentPrepRange(toPrepTime(store.settings), now)) : null
        }
        deliveryEnabled={deliveryEnabled}
        pickupEnabled={Boolean(store.settings?.pickupEnabled)}
        minDeliveryFee={minDeliveryFee}
        minOrderValue={store.settings?.minOrderValue ?? 0}
        address={store.address}
        payments={[
          ...(store.settings?.acceptsPix ? ['Pix'] : []),
          ...(store.settings?.acceptsCash ? ['dinheiro'] : []),
          ...(store.settings?.acceptsCardOnDelivery ? ['cartão no recebimento'] : []),
        ]}
        loyalty={loyalty}
        coupons={coupons}
        account={account}
      />
    </>
  );
}
