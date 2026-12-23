import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';

import { PublicOrderHistory } from '@/components/storefront/public-order-history';
import { getPublicStoreShellBySlug } from '@/server/queries/public-store';
import { CONSUMER_SESSION_COOKIE } from '@/server/services/consumer-auth.service';

/**
 * A lista do aparelho mora no layout, que não é trocado quando a página chega:
 * por isso existe um esqueleto só, e a busca começa junto com a abertura da aba.
 * A página traz apenas o que depende da conta.
 */
export default async function OrdersLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ storeSlug: string }>;
}) {
  const { storeSlug } = await params;
  const [store, cookieStore] = await Promise.all([getPublicStoreShellBySlug(storeSlug), cookies()]);
  if (!store) notFound();

  return (
    <div className="storefront-page-bottom-safe">
      <main className="storefront-orders-main">
        <h1 className="storefront-orders-title">Pedidos</h1>
        <PublicOrderHistory
          storeId={store.id}
          storeSlug={store.slug}
          storeName={store.name}
          timeZone={store.timeZone}
          whatsapp={store.whatsapp}
          phone={store.phone}
          emptyHandledElsewhere={cookieStore.has(CONSUMER_SESSION_COOKIE)}
        />
        {children}
      </main>
    </div>
  );
}
