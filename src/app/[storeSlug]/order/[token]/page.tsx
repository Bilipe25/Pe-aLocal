import { notFound, redirect } from 'next/navigation';
import { MapPin, MessageCircle, Receipt } from 'lucide-react';
import {
  getOrderByPublicToken,
  isPublicOrderTokenExpired,
} from '@/server/repositories/order.repository';
import {
  getCanonicalPublicStoreSlug,
  getPublicStoreShellBySlug,
} from '@/server/queries/public-store';
import { formatCurrency } from '@/lib/utils';
import { PixPaymentInfo } from '@/components/storefront/pix-payment-info';
import { buildStaticPixPayload } from '@/lib/pix/br-code';
import { qrSvg } from '@/lib/qr/qr-download';
import { OnlinePixPayment } from '@/components/storefront/online-pix-payment';
import { cache } from 'react';
import { CustomerOrderTracking } from '@/components/storefront/customer-order-tracking';
import {
  CustomerOrderAccessBoundary,
  ExpiredOrderAccess,
} from '@/components/storefront/customer-order-access-boundary';
import { StorePurchaseHeader } from '@/components/storefront/store-purchase-header';
import { ConsumerAuthPanel } from '@/components/storefront/consumer-auth-panel';
import { getConsumerVerificationMethod } from '@/server/consumer-verification/provider';
import { privateCustomerOrderChannel } from '@/lib/pusher/customer-channel';
import {
  getPublicPaymentStatusLabel,
  toCustomerOrderTrackingState,
} from '@/server/services/customer-order-tracking.service';
import { getPublicVapidKey } from '@/lib/web-push/config';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { getOrderReviewByPublicToken } from '@/server/services/order-review.service';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const getTrackedOrder = cache(getOrderByPublicToken);

interface OrderPageProps {
  params: Promise<{ storeSlug: string; token: string }>;
}

export async function generateMetadata({ params }: OrderPageProps) {
  const { storeSlug, token } = await params;
  const store = await getPublicStoreShellBySlug(storeSlug);
  const order = await getTrackedOrder(token);

  if (!order || !store || order.store.slug !== storeSlug) {
    return {
      title: 'Pedido não encontrado',
      robots: { index: false, follow: false, nocache: true },
      referrer: 'no-referrer',
    };
  }

  return {
    title: `Pedido #${order.orderNumber}`,
    robots: { index: false, follow: false, nocache: true },
    referrer: 'no-referrer',
  };
}

function formatPickupAddress(
  address: {
    street: string;
    number: string;
    complement: string | null;
    neighborhood: string;
    city: string;
    state: string;
  } | null,
) {
  if (!address) return null;
  const street = [`${address.street}, ${address.number}`, address.complement]
    .filter(Boolean)
    .join(' · ');
  return `${street} — ${address.neighborhood}, ${address.city}/${address.state}`;
}

const modalityMap = {
  DELIVERY: 'Entrega',
  PICKUP: 'Retirada',
  DINE_IN: 'Salão',
};

const paymentMap = {
  PIX: 'Pix',
  CASH: 'Dinheiro',
  CARD_ON_DELIVERY: 'Cartão no recebimento',
  CARD_IN_PERSON: 'Cartão na mesa',
};

export default async function OrderPage({ params }: OrderPageProps) {
  const { storeSlug, token } = await params;
  const store = await getPublicStoreShellBySlug(storeSlug);
  const order = await getTrackedOrder(token);

  if (!order || !store) {
    if (await isPublicOrderTokenExpired(token, storeSlug)) {
      return <ExpiredOrderAccess storeSlug={storeSlug} />;
    }
    notFound();
  }

  if (order.store.slug !== storeSlug) {
    const canonicalSlug = await getCanonicalPublicStoreSlug(storeSlug);
    if (canonicalSlug && canonicalSlug === order.store.slug) {
      redirect(`/${canonicalSlug}/order/${token}`);
    }
    notFound();
  }

  const initialTrackingState = toCustomerOrderTrackingState({
    ...order,
    estimatedTimeMinMinutes: order.store.settings?.estimatedTimeMinMinutes ?? 30,
    estimatedTimeMaxMinutes: order.store.settings?.estimatedTimeMaxMinutes ?? 50,
  });
  const trackingChannel = await privateCustomerOrderChannel(order.publicToken);
  const pickupAddress =
    order.modality === 'PICKUP' ? formatPickupAddress(order.store.address) : null;
  const pixPayload =
    order.paymentMethod === 'PIX' && order.payment?.provider === null
      ? buildStaticPixPayload({
          keyType: order.store.settings?.pixKeyType ?? null,
          key: order.store.settings?.pixKey ?? null,
          recipientName: order.store.settings?.pixRecipient || order.store.name,
          city: order.store.address?.city ?? null,
          amountCents: order.total,
          reference: `PEDIDO${String(order.orderNumber).padStart(4, '0')}`,
        })
      : null;
  const contactUrl = storeWhatsappUrl(
    order.store.whatsapp,
    `Olá! Sobre o pedido #${String(order.orderNumber).padStart(4, '0')} na ${order.store.name}.`,
  );

  return (
    <CustomerOrderAccessBoundary storeSlug={order.store.slug}>
      <div className="storefront-page-bottom-safe">
        <StorePurchaseHeader
          backHref={`/${order.store.slug}/orders`}
          backLabel="Voltar para meus pedidos"
          title={`Pedido #${order.orderNumber}`}
          storeName={store.name}
          logoImageUrl={store.customization.assets.logo?.url ?? store.logoUrl}
          logoImageAssetId={store.customization.assets.logo?.id ?? null}
        />

        <main className="storefront-tracking-main">
          <CustomerOrderTracking
            publicToken={order.publicToken}
            storeSlug={order.store.slug}
            channelName={trackingChannel}
            timeZone={order.store.timeZone}
            initialState={initialTrackingState}
            publicVapidKey={getPublicVapidKey()}
            automaticPayment={order.payment?.provider === 'MERCADO_PAGO'}
            storeWhatsapp={order.store.whatsapp}
            storeName={order.store.name}
            storeId={order.storeId}
            initialReview={
              order.status === 'DELIVERED'
                ? await getOrderReviewByPublicToken(order.publicToken, order.store.slug)
                : null
            }
          />

          {order.payment?.provider === 'MERCADO_PAGO' &&
            order.paymentStatus === 'PENDING' &&
            order.mercadoPagoPayment && (
              <OnlinePixPayment
                storeSlug={order.store.slug}
                publicToken={order.publicToken}
                timeZone={order.store.timeZone}
                initialPayment={{
                  creationStatus: order.mercadoPagoPayment.creationStatus,
                  qrCode: order.mercadoPagoPayment.qrCode,
                  ticketUrl: order.mercadoPagoPayment.ticketUrl,
                  expiresAt: order.mercadoPagoPayment.expiresAt?.toISOString() ?? null,
                }}
              />
            )}

          {/* Pix Instructions */}
          {order.paymentMethod === 'PIX' &&
            order.payment?.provider === null &&
            ['PENDING', 'CUSTOMER_REPORTED_PAID'].includes(order.paymentStatus) && (
              <PixPaymentInfo
                pixKeyType={order.store.settings?.pixKeyType ?? null}
                pixKey={order.store.settings?.pixKey ?? null}
                pixRecipient={order.store.settings?.pixRecipient ?? null}
                pixBank={order.store.settings?.pixBank ?? null}
                pixInstructions={order.store.settings?.pixInstructions ?? null}
                total={order.total}
                orderNumber={order.orderNumber}
                storeWhatsapp={order.store.whatsapp}
                storeName={order.store.name}
                publicToken={order.publicToken}
                paymentStatus={order.paymentStatus}
                pixPayload={pixPayload}
                pixQrSvg={pixPayload ? qrSvg(pixPayload) : null}
              />
            )}

          {/* Resumo dos Itens */}
          <section className="storefront-tracking-card">
            <h3 className="storefront-tracking-card-title">Itens do pedido</h3>
            <div className="storefront-tracking-items">
              {order.items.map((item) => (
                <div key={item.id} className="storefront-tracking-item">
                  <div className="storefront-tracking-item-info">
                    <span className="storefront-tracking-item-name">
                      {item.quantity}x {item.productName}
                    </span>
                    {item.options.length > 0 && (
                      <p className="storefront-tracking-item-options">
                        {item.options.map((o) => o.optionName).join(', ')}
                      </p>
                    )}
                    {item.notes && (
                      <p className="storefront-tracking-item-notes">&quot;{item.notes}&quot;</p>
                    )}
                  </div>
                  <span className="storefront-tracking-item-price">
                    {formatCurrency(item.itemTotal)}
                  </span>
                </div>
              ))}
            </div>

            <div className="storefront-tracking-totals">
              <div className="storefront-tracking-total-row">
                <span>Subtotal</span>
                <span className="storefront-tracking-total-value">
                  {formatCurrency(order.subtotal)}
                </span>
              </div>
              {order.deliveryFee > 0 && (
                <div className="storefront-tracking-total-row">
                  <span>Taxa de entrega</span>
                  <span className="storefront-tracking-total-value">
                    {formatCurrency(order.deliveryFee)}
                  </span>
                </div>
              )}
              {order.discount > 0 && (
                <div className="storefront-tracking-total-row">
                  <span>Descontos</span>
                  <span className="storefront-tracking-total-value">
                    −{formatCurrency(order.discount)}
                  </span>
                </div>
              )}
              <div className="storefront-tracking-total-row is-grand-total">
                <span>Total</span>
                <span className="storefront-tracking-grand-total">
                  {formatCurrency(order.total)}
                </span>
              </div>
            </div>
          </section>

          {/* Informações de Entrega/Retirada e Pagamento */}
          <div className="storefront-tracking-info-grid">
            <div className="storefront-tracking-card">
              <div className="storefront-tracking-info-label">
                <MapPin aria-hidden="true" />
                <span>{modalityMap[order.modality]}</span>
              </div>
              <p className="storefront-tracking-info-value">
                {order.modality === 'DELIVERY'
                  ? order.deliveryAddress
                  : order.modality === 'DINE_IN'
                    ? (order.diningTableLabelSnapshot ?? 'No salão')
                    : pickupAddress
                      ? `Retire em: ${pickupAddress}`
                      : 'Na loja'}
              </p>
              {order.modality === 'PICKUP' && pickupAddress && (
                <a
                  className="storefront-link mt-1 inline-flex min-h-11 items-center text-sm font-semibold"
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pickupAddress)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Abrir no mapa
                </a>
              )}
            </div>

            <div className="storefront-tracking-card">
              <div className="storefront-tracking-info-label">
                <Receipt aria-hidden="true" />
                <span>Pagamento</span>
              </div>
              <p className="storefront-tracking-info-value">{paymentMap[order.paymentMethod]}</p>
              <p className="storefront-tracking-info-detail">
                {getPublicPaymentStatusLabel({
                  paymentStatus: order.paymentStatus,
                  provider: order.payment?.provider ?? null,
                  cancellationReasonCode: order.cancellationReasonCode,
                })}
              </p>
              {order.paymentMethod === 'CASH' && order.changeFor && (
                <p className="storefront-tracking-info-detail">
                  Troco para {formatCurrency(order.changeFor)}
                </p>
              )}
            </div>
          </div>
          {contactUrl ? (
            <a
              className="storefront-tracking-card text-tinta flex min-h-11 items-center gap-2 text-sm font-semibold"
              href={contactUrl}
              target="_blank"
              rel="noreferrer"
            >
              <MessageCircle aria-hidden="true" className="h-4 w-4" />
              Falar com a loja no WhatsApp
            </a>
          ) : null}
          {order.customerId && order.store.entitlement?.consumerIdentityEnabled ? (
            <ConsumerAuthPanel
              storeSlug={order.store.slug}
              storeName={order.store.name}
              purpose="ORDER_CLAIM"
              trackingToken={order.publicToken}
              verificationMethod={getConsumerVerificationMethod()}
            />
          ) : null}
        </main>
      </div>
    </CustomerOrderAccessBoundary>
  );
}
