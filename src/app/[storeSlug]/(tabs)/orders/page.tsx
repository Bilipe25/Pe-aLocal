import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';

import { ConsumerAuthPanel } from '@/components/storefront/consumer-auth-panel';
import { ConsumerOrderHistory } from '@/components/storefront/consumer-order-history';
import { OrdersAccountEmpty } from '@/components/storefront/orders-account-status';
import { getPublicStoreShellBySlug } from '@/server/queries/public-store';
import { AuthenticationError } from '@/server/errors';
import {
  getConsumerVerificationMethod,
  isConsumerVerificationReady,
} from '@/server/consumer-verification/provider';
import { listConsumerOrders } from '@/server/services/consumer-account.service';
import {
  CONSUMER_SESSION_COOKIE,
  getConsumerStoreScope,
} from '@/server/services/consumer-auth.service';

export const metadata: Metadata = {
  title: 'Pedidos',
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nocache: true,
  },
};

/** O que depende da conta. A lista do aparelho está no layout desta aba. */
export default async function OrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeSlug: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { storeSlug } = await params;
  const store = await getPublicStoreShellBySlug(storeSlug);
  if (!store) notFound();
  if (store.slug !== storeSlug) redirect(`/${store.slug}/orders`);

  const scope = await getConsumerStoreScope(store.slug);
  const featureEnabled = scope?.entitlement?.consumerIdentityEnabled === true;
  const sessionToken = (await cookies()).get(CONSUMER_SESSION_COOKIE)?.value;
  const requestedPage = Number((await searchParams).page ?? '1');
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  let verifiedOrders: Awaited<ReturnType<typeof listConsumerOrders>> | null = null;
  if (featureEnabled && sessionToken) {
    try {
      verifiedOrders = await listConsumerOrders({
        storeSlug: store.slug,
        sessionToken,
        page,
      });
    } catch (error) {
      if (!(error instanceof AuthenticationError)) throw error;
    }
  }

  if (verifiedOrders) {
    return (
      <ConsumerOrderHistory
        storeId={store.id}
        storeSlug={store.slug}
        timeZone={store.timeZone}
        linked={verifiedOrders.linked}
        customerName={verifiedOrders.customerName}
        active={verifiedOrders.active}
        previous={verifiedOrders.previous}
        hasMore={verifiedOrders.hasMore}
        page={page}
      />
    );
  }
  return (
    <>
      {sessionToken ? <OrdersAccountEmpty storeSlug={store.slug} /> : null}
      {featureEnabled && isConsumerVerificationReady() ? (
        <ConsumerAuthPanel
          storeSlug={store.slug}
          storeName={store.name}
          verificationMethod={getConsumerVerificationMethod()}
        />
      ) : null}
    </>
  );
}
