import { notFound, redirect } from 'next/navigation';
import { summarizeAdjustments } from '@/lib/checkout/adjustment-summary';
import { MapPin, MessageCircle, Receipt } from 'lucide-react';
import Link from 'next/link';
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
import { canOfferOrderClaim } from '@/server/services/consumer-auth.service';
import { privateCustomerOrderChannel } from '@/lib/pusher/customer-channel';
import {
  getPublicPaymentStatusLabel,
  toCustomerOrderTrackingState,
} from '@/server/services/customer-order-tracking.service';
import { getPublicVapidKey } from '@/lib/web-push/config';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { OrderDetailsCard } from '@/components/storefront/order-details-card';
import { isStorefrontNewLookEnabled } from '@/server/storefront-new-look';
import { getOrderReviewByPublicToken } from '@/server/services/order-review.service';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const getTrackedOrder = cache(getOrderByPublicToken);

interface OrderPageProps {
  params: Promise<{ storeSlug: string; token: string }>;
}

export async function generateMetadata({ params }: OrderPageProps) {
  const { storeSlug, token } = await params;
  // Loja e pedido não dependem um do outro: busca os dois ao mesmo tempo.
  const [store, order] = await Promise.all([
    getPublicStoreShellBySlug(storeSlug),
    getTrackedOrder(token),
  ]);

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

/** "Feito hoje, 13:12" / "Feito em 8 dez., 19:50", no fuso da loja. */
function formatPlacedAt(value: Date, timeZone: string, now = new Date()) {
  const day = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(date);
  const time = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
  if (day(value) === day(now)) return `Feito hoje, ${time}`;
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  if (day(value) === day(yesterday)) return `Feito ontem, ${time}`;
  const date = new Intl.DateTimeFormat('pt-BR', { timeZone, day: 'numeric', month: 'short' })
    .format(value)
    .replace(' de ', ' ');
  return `Feito em ${date}, ${time}`;
}

/**
 * Dinheiro e cartão se pagam depois: "Pagamento pendente" soava como problema.
 * Para esses meios, diz quando pagar; o resto segue o rótulo do pagamento.
 */
function paymentWhenLabel(order: {
  paymentMethod: keyof typeof paymentMap;
  paymentStatus: string;
  status: string;
  modality: keyof typeof modalityMap;
}) {
  if (order.paymentStatus !== 'PENDING' || order.status === 'CANCELLED') return null;
  if (order.paymentMethod === 'PIX') return null;
  if (order.modality === 'DELIVERY') return 'Pague na entrega';
  if (order.modality === 'PICKUP') return 'Pague na retirada';
  return 'Pague na mesa';
}

const paymentMap = {
  PIX: 'Pix',
  CASH: 'Dinheiro',
  CARD_ON_DELIVERY: 'Cartão no recebimento',
  CARD_IN_PERSON: 'Cartão na mesa',
};

export default async function OrderPage({ params }: OrderPageProps) {
  const { storeSlug, token } = await params;
  // Loja e pedido não dependem um do outro: busca os dois ao mesmo tempo.
  const [store, order] = await Promise.all([
    getPublicStoreShellBySlug(storeSlug),
    getTrackedOrder(token),
  ]);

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
  // Cada cupom e oferta aparece pelo nome; somas iguais às gravadas no pedido.
  const discountRows = summarizeAdjustments(
    (order.priceAdjustments ?? []).map((adjustment) => ({
      type: adjustment.adjustmentType,
      label: adjustment.labelSnapshot,
      amount: adjustment.amount,
      sourceId: adjustment.sourceIdSnapshot,
    })),
  );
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

  const onlinePix =
    order.payment?.provider === 'MERCADO_PAGO' &&
    order.paymentStatus === 'PENDING' &&
    order.mercadoPagoPayment ? (
      <OnlinePixPayment
        storeSlug={order.store.slug}
        publicToken={order.publicToken}
        timeZone={order.store.timeZone}
        amount={order.total}
        storeName={order.store.name}
        initialPayment={{
          creationStatus: order.mercadoPagoPayment.creationStatus,
          qrCode: order.mercadoPagoPayment.qrCode,
          ticketUrl: order.mercadoPagoPayment.ticketUrl,
          expiresAt: order.mercadoPagoPayment.expiresAt?.toISOString() ?? null,
        }}
      />
    ) : null;
  const manualPix =
    order.paymentMethod === 'PIX' &&
    order.payment?.provider === null &&
    ['PENDING', 'CUSTOMER_REPORTED_PAID'].includes(order.paymentStatus) ? (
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
    ) : null;
  const tracking = (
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
      placedAt={order.createdAt.toISOString()}
      paymentShownAbove={Boolean(onlinePix)}
      initialReview={
        order.status === 'DELIVERED'
          ? await getOrderReviewByPublicToken(order.publicToken, order.store.slug)
          : null
      }
    />
  );
  const claimPanel =
    order.store.entitlement?.consumerIdentityEnabled &&
    order.status === 'DELIVERED' &&
    (await canOfferOrderClaim(order.id)) ? (
      <ConsumerAuthPanel
        storeSlug={order.store.slug}
        storeName={order.store.name}
        purpose="ORDER_CLAIM"
        trackingToken={order.publicToken}
        verificationMethod={getConsumerVerificationMethod()}
      />
    ) : null;
  const mapHref = pickupAddress
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pickupAddress)}`
    : null;

  if (isStorefrontNewLookEnabled(order.store.slug)) {
    // Falta pagar: o Pix vem antes de tudo. Depois disso, o andamento é o principal.
    const paymentFirst =
      Boolean(onlinePix) ||
      (Boolean(manualPix) &&
        order.paymentStatus === 'PENDING' &&
        (order.status === 'PENDING' || order.status === 'AWAITING_PAYMENT'));
    // Pix em aberto: o cartão dele muda sozinho, e um texto fixo aqui o contradiria.
    // Cancelado sem pagar: "pendente" pareceria uma cobrança.
    const paymentDetail =
      onlinePix || (order.status === 'CANCELLED' && order.paymentStatus === 'PENDING')
        ? null
        : (paymentWhenLabel(order) ??
          getPublicPaymentStatusLabel({
            paymentStatus: order.paymentStatus,
            provider: order.payment?.provider ?? null,
            cancellationReasonCode: order.cancellationReasonCode,
          }));
    const payment = paymentDetail?.startsWith('Pix ')
      ? paymentDetail
      : [paymentMap[order.paymentMethod], paymentDetail?.toLowerCase()].filter(Boolean).join(' · ');
    const change =
      order.paymentMethod === 'CASH' && order.changeFor
        ? ` · troco para ${formatCurrency(order.changeFor)}`
        : '';
    return (
      <CustomerOrderAccessBoundary storeSlug={order.store.slug}>
        <div className="storefront-page-bottom-safe storefront-order-page">
          <StorePurchaseHeader
            backHref={`/${order.store.slug}/orders`}
            backLabel="Voltar para meus pedidos"
            title={`Pedido #${order.orderNumber}`}
            storeName={store.name}
          />
          <main className="storefront-tracking-main">
            {paymentFirst && (onlinePix ?? manualPix)}
            {tracking}
            {!paymentFirst && manualPix}
            <OrderDetailsCard
              modality={order.modality}
              place={
                order.modality === 'DELIVERY'
                  ? `Entrega · ${order.deliveryAddress ?? 'endereço combinado com a loja'}`
                  : order.modality === 'DINE_IN'
                    ? (order.diningTableLabelSnapshot ?? 'No salão')
                    : `Retirada · ${pickupAddress ?? 'na loja'}`
              }
              mapHref={mapHref}
              paymentMethod={order.paymentMethod}
              payment={`${payment}${change}`}
              items={order.items}
              subtotal={order.subtotal}
              deliveryFee={order.deliveryFee}
              discounts={
                order.discount === 0
                  ? []
                  : discountRows.length > 0
                    ? discountRows.map((row) => ({
                        key: row.key,
                        label: row.type === 'FREE_DELIVERY' ? 'Entrega grátis' : row.label,
                        amount: row.amount,
                      }))
                    : [{ key: 'discount', label: 'Descontos', amount: order.discount }]
              }
              total={order.total}
            />
            {claimPanel}
            <Link href={`/${order.store.slug}`} className="storefront-order-menu-link">
              Voltar ao cardápio
            </Link>
          </main>
        </div>
      </CustomerOrderAccessBoundary>
    );
  }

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
          {tracking}

          {onlinePix}

          {/* Pix Instructions */}
          {manualPix}

          {/* Resumo dos Itens */}
          <section className="storefront-tracking-card">
            <div className="storefront-tracking-card-heading">
              <h3 className="storefront-tracking-card-title">Itens do pedido</h3>
              <span className="storefront-tracking-placed-at">
                {formatPlacedAt(order.createdAt, order.store.timeZone)}
              </span>
            </div>
            <div className="storefront-tracking-items">
              {order.items.map((item) => (
                <div key={item.id} className="storefront-tracking-item">
                  <div className="storefront-tracking-item-info">
                    <span className="storefront-tracking-item-name">
                      {item.quantity}× {item.productName}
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
              {order.discount > 0 &&
                (discountRows.length > 0 ? (
                  discountRows.map((row) => (
                    <div key={row.key} className="storefront-tracking-total-row">
                      <span>{row.type === 'FREE_DELIVERY' ? 'Entrega grátis' : row.label}</span>
                      <span className="storefront-tracking-total-value">
                        −{formatCurrency(row.amount)}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="storefront-tracking-total-row">
                    <span>Descontos</span>
                    <span className="storefront-tracking-total-value">
                      −{formatCurrency(order.discount)}
                    </span>
                  </div>
                ))}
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
                {paymentWhenLabel(order) ??
                  getPublicPaymentStatusLabel({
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
              className="storefront-tracking-card storefront-tracking-contact text-tinta flex min-h-11 items-center gap-2 text-sm font-semibold"
              href={contactUrl}
              target="_blank"
              rel="noreferrer"
            >
              <MessageCircle aria-hidden="true" className="h-4 w-4" />
              Falar com a loja no WhatsApp
            </a>
          ) : null}
          {/* Só depois da entrega, com o envio de código ligado e se a ficha
              ainda não tem conta (o servidor recusa a ligação nos outros casos). */}
          {claimPanel}
        </main>
      </div>
    </CustomerOrderAccessBoundary>
  );
}
