import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';

import { ConsumerAddresses } from '@/components/storefront/consumer-addresses';
import { StorePurchaseHeader } from '@/components/storefront/store-purchase-header';
import { getPublicStoreShellBySlug } from '@/server/queries/public-store';
import { listConsumerAddresses } from '@/server/services/consumer-address.service';
import {
  CONSUMER_SESSION_COOKIE,
  requireConsumerForStore,
} from '@/server/services/consumer-auth.service';

export const dynamic = 'force-dynamic';
export default async function ConsumerAddressesPage({
  params,
}: {
  params: Promise<{ storeSlug: string }>;
}) {
  const { storeSlug } = await params;
  const store = await getPublicStoreShellBySlug(storeSlug);
  if (!store) notFound();

  const token = (await cookies()).get(CONSUMER_SESSION_COOKIE)?.value;
  let hasCustomer;
  try {
    const authorized = await requireConsumerForStore({
      storeSlug: store.slug,
      sessionToken: token,
    });
    hasCustomer = Boolean(authorized.consumer.customer);
  } catch {
    redirect(`/${store.slug}/orders`);
  }
  // Conta sem pedido nesta empresa ainda não tem ficha onde guardar endereços.
  const addresses = hasCustomer
    ? await listConsumerAddresses({ storeSlug: store.slug, sessionToken: token })
    : null;

  return (
    <div className="storefront-page-bottom-safe">
      <StorePurchaseHeader
        backHref={`/${store.slug}/account`}
        backLabel="Voltar à conta"
        title="Meus endereços"
        storeName={store.name}
        logoImageUrl={store.customization.assets.logo?.url ?? store.logoUrl}
        logoImageAssetId={store.customization.assets.logo?.id ?? null}
      />
      <main className="storefront-orders-main storefront-consumer-addresses">
        <p className="text-text-secondary mb-5 text-sm">
          O frete e a área de entrega serão recalculados no checkout.
        </p>
        {addresses ? (
          <ConsumerAddresses storeSlug={store.slug} addresses={addresses} />
        ) : (
          <div className="border-border bg-surface-tertiary rounded-xl border p-4">
            <h2 className="font-bold">Nenhum endereço guardado ainda</h2>
            <p className="text-text-secondary mt-1 text-sm">
              O endereço do seu primeiro pedido com a conta aberta fica salvo aqui para as próximas
              compras.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
