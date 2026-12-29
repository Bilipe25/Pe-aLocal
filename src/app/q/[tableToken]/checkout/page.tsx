import { ArrowLeft } from 'lucide-react';
import { cookies } from 'next/headers';
import Link from 'next/link';

import { DineInCheckout } from '@/components/storefront/dine-in-checkout';
import { DineInUnavailable } from '@/components/storefront/dine-in-unavailable';
import { StoreClosedBanner } from '@/components/storefront/store-closed-banner';
import { getPublicVapidKey } from '@/lib/web-push/config';
import { getPublicLoyaltyPromise } from '@/server/queries/public-loyalty';
import {
  CONSUMER_SESSION_COOKIE,
  requireConsumerForStore,
} from '@/server/services/consumer-auth.service';
import { getDineInEarningRule } from '@/server/services/dine-in-loyalty.service';
import { getDineInStorefrontContext } from '@/server/services/dine-in-storefront.service';

export const dynamic = 'force-dynamic';

/** O aviso é só um complemento: se algo falhar aqui, o pedido da mesa segue sem ele. */
async function getLoyaltyNote(store: { id: string; tenantId: string; slug: string }) {
  const sessionToken = (await cookies()).get(CONSUMER_SESSION_COOKIE)?.value;
  if (!sessionToken) return null;
  try {
    if (!(await getPublicLoyaltyPromise(store.id, store.tenantId))) return null;
    const { consumer } = await requireConsumerForStore({ storeSlug: store.slug, sessionToken });
    const rule = await getDineInEarningRule({
      tenantId: store.tenantId,
      storeId: store.id,
      consumerIdentityId: consumer.identityId,
    });
    if (!rule) return { counts: false, minimumEarningValue: 0 };
    // Quem ainda não tem ficha nesta loja não ganha ponto na mesa: melhor não prometer.
    return consumer.customer
      ? { counts: true, minimumEarningValue: rule.minimumEarningValue }
      : null;
  } catch {
    return null;
  }
}

export default async function DineInCheckoutPage({
  params,
}: {
  params: Promise<{ tableToken: string }>;
}) {
  const { tableToken } = await params;
  const context = await getDineInStorefrontContext(tableToken);
  if (context.state !== 'READY') {
    return <DineInUnavailable state={context.state} storeName={context.store?.name} />;
  }
  if (!context.store.availability.acceptingOrders) {
    return (
      <main className="dine-in-closed">
        <Link href={`/q/${tableToken}`} className="dine-in-back-link">
          <ArrowLeft aria-hidden="true" /> Voltar ao cardápio
        </Link>
        <p className="dine-in-table-chip">Você está na {context.table.label}</p>
        <StoreClosedBanner availability={context.store.availability} />
      </main>
    );
  }
  return (
    <DineInCheckout
      tableToken={tableToken}
      tableLabel={context.table.label}
      storeSlug={context.store.slug}
      storeName={context.store.name}
      cartScopeId={context.cartScopeId}
      paymentMethods={context.paymentMethods}
      publicVapidKey={getPublicVapidKey()}
      loyaltyNote={await getLoyaltyNote(context.store)}
    />
  );
}
