import { Utensils } from 'lucide-react';
import { notFound } from 'next/navigation';

import { CustomerOrderTracking } from '@/components/storefront/customer-order-tracking';
import { DiningSessionActions } from '@/components/storefront/dining-session-actions';
import { OnlinePixPayment } from '@/components/storefront/online-pix-payment';
import { PixPendingNote } from '@/components/storefront/pix-look';
import { StorePurchaseHeader } from '@/components/storefront/store-purchase-header';
import { StorefrontThemeShell } from '@/components/storefront/storefront-theme-shell';
import { getPublicVapidKey } from '@/lib/web-push/config';
import { privateCustomerOrderChannel } from '@/lib/pusher/customer-channel';
import { getOrderByPublicToken } from '@/server/repositories/order.repository';
import { getPublicStoreBySlug } from '@/server/queries/public-store';
import {
  secondsUntil,
  toCustomerOrderTrackingState,
} from '@/server/services/customer-order-tracking.service';
import { getDineInStorefrontContext } from '@/server/services/dine-in-storefront.service';

export const dynamic = 'force-dynamic';

export default async function DineInOrderPage({
  params,
}: {
  params: Promise<{ tableToken: string; token: string }>;
}) {
  const { tableToken, token } = await params;
  const [context, order] = await Promise.all([
    getDineInStorefrontContext(tableToken),
    getOrderByPublicToken(token),
  ]);
  if (!order || order.modality !== 'DINE_IN') {
    notFound();
  }
  if (context.state === 'READY' && order.diningTableId !== context.table.id) notFound();
  const store = await getPublicStoreBySlug(order.store.slug);
  if (!store) notFound();

  const initialState = toCustomerOrderTrackingState({
    ...order,
    estimatedTimeMinMinutes: order.store.settings?.estimatedTimeMinMinutes ?? 30,
    estimatedTimeMaxMinutes: order.store.settings?.estimatedTimeMaxMinutes ?? 50,
  });
  const channelName = await privateCustomerOrderChannel(order.publicToken);

  const config = store.customization.config;
  const activeSession =
    order.diningTableSession?.status === 'OPEN' ? order.diningTableSession : null;
  const effectiveTableLabel = activeSession?.diningTable.label ?? order.diningTableLabelSnapshot;

  const onlinePix =
    order.payment?.provider === 'MERCADO_PAGO' &&
    order.paymentStatus === 'PENDING' &&
    order.mercadoPagoPayment ? (
      <OnlinePixPayment
        storeSlug={order.store.slug}
        rebuildBaseHref={`/q/${tableToken}`}
        publicToken={order.publicToken}
        timeZone={order.store.timeZone}
        amount={order.total}
        storeName={order.store.name}
        initialPayment={{
          creationStatus: order.mercadoPagoPayment.creationStatus,
          qrCode: order.mercadoPagoPayment.qrCode,
          ticketUrl: order.mercadoPagoPayment.ticketUrl,
          expiresAt: order.mercadoPagoPayment.expiresAt?.toISOString() ?? null,
          remainingSeconds: secondsUntil(order.mercadoPagoPayment.expiresAt),
        }}
      />
    ) : null;
  return (
    <StorefrontThemeShell
      config={config}
      className={['storefront-page-bottom-safe', 'storefront-order-page'].filter(Boolean).join(' ')}
    >
      <StorePurchaseHeader
        backHref={activeSession ? `/q/s/${activeSession.publicToken}` : `/q/${tableToken}`}
        backLabel={activeSession ? 'Ver pedidos e conta' : 'Voltar ao cardápio'}
        title={`Pedido #${order.orderNumber}`}
        storeName={store.name}
        logoImageUrl={store.customization.assets.logo?.url ?? store.logoUrl}
        logoImageAssetId={store.customization.assets.logo?.id ?? null}
      />
      <div className="dine-in-context-banner" role="status">
        <Utensils aria-hidden="true" />
        <span>
          Pedido para <strong>{effectiveTableLabel}</strong>
        </span>
      </div>
      <main className="storefront-tracking-main">
        {/* Enquanto falta pagar, o Pix vem antes do andamento. */}
        {onlinePix && (
          <PixPendingNote title="Falta só pagar o Pix">
            A cozinha recebe o pedido assim que o pagamento cair.
          </PixPendingNote>
        )}
        {onlinePix}
        <CustomerOrderTracking
          publicToken={order.publicToken}
          storeSlug={order.store.slug}
          rebuildBaseHref={`/q/${tableToken}`}
          channelName={channelName}
          timeZone={order.store.timeZone}
          initialState={initialState}
          publicVapidKey={getPublicVapidKey()}
          automaticPayment={order.payment?.provider === 'MERCADO_PAGO'}
          placedAt={order.createdAt.toISOString()}
          paymentShownAbove={Boolean(onlinePix)}
          total={order.total}
          storeName={order.store.name}
        />

        {activeSession ? (
          <DiningSessionActions
            sessionToken={activeSession.publicToken}
            continueOrderingHref={`/q/s/${activeSession.publicToken}/menu`}
            continueVariant="outline"
            assistanceRequested={activeSession.serviceRequests.some(
              (request) => request.type === 'ASSISTANCE',
            )}
            billRequested={activeSession.serviceRequests.some((request) => request.type === 'BILL')}
            publicOperationsEnabled={activeSession.store.entitlement?.dineInQrEnabled === true}
          />
        ) : null}
      </main>
    </StorefrontThemeShell>
  );
}
