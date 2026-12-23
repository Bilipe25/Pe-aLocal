import { ChevronRight, Clock3, MessageCircle, Phone, UtensilsCrossed } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { ProductImage } from '@/components/storefront/product-image';
import {
  orderDateLabel,
  orderForecastLabel,
  orderItemsLabel,
  orderLateLabel,
  orderModalityLabel,
  orderProgress,
  orderStatusLabel,
} from '@/features/storefront/order-summary';
import { cn, formatCurrency } from '@/lib/utils';
import type { CustomerOrderSummaryDTO } from '@/types/order-tracking';

function OrderThumb({ order }: { order: CustomerOrderSummaryDTO }) {
  return (
    <span className="storefront-order-thumb" aria-hidden="true">
      {order.image ? (
        <ProductImage
          name=""
          imageUrl={order.image.url}
          imageAssetId={order.image.assetId}
          sizes="48px"
          width={96}
          fallback={<UtensilsCrossed />}
        />
      ) : (
        <UtensilsCrossed />
      )}
    </span>
  );
}

function OrderMeta({ children }: { children: ReactNode }) {
  return <span className="storefront-order-card-meta">{children}</span>;
}

/** O pedido em andamento mais recente: a situação é o que se lê primeiro. */
export function FeaturedOrderCard({
  order,
  createdAt,
  href,
  timeZone,
  contactUrl,
}: {
  order: CustomerOrderSummaryDTO;
  createdAt: string;
  href: string;
  timeZone: string;
  contactUrl: string | null;
}) {
  const late = order.delay === 'LATE';
  const progress = orderProgress(order);
  const forecast = late ? null : orderForecastLabel(order, timeZone);
  return (
    <li className={cn('storefront-order-card is-featured', late && 'is-late')}>
      <div className="storefront-order-card-top">
        <span>Pedido #{order.orderNumber}</span>
        {order.totalCents ? <strong>{formatCurrency(order.totalCents)}</strong> : null}
      </div>
      <p className="storefront-order-card-status">{orderStatusLabel(order)}</p>
      {forecast && <p className="storefront-order-card-forecast">{forecast}</p>}
      <div className="storefront-order-progress">
        <span className="storefront-order-progress-bar" aria-hidden="true">
          {Array.from({ length: progress.total }, (_, index) => (
            <i key={index} className={index < progress.done ? 'is-done' : undefined} />
          ))}
        </span>
        <span className="sr-only">
          Etapa {progress.done} de {progress.total}
        </span>
        <span className="storefront-order-progress-ends" aria-hidden="true">
          <span>Recebido</span>
          <span>{progress.lastLabel}</span>
        </span>
      </div>
      {late && (
        <>
          <div className="storefront-order-late">
            <Clock3 aria-hidden="true" />
            <p>
              <strong>Passou da previsão</strong>
              <span>{orderLateLabel(order, timeZone)} Fale com a loja para saber como está.</span>
            </p>
          </div>
          <div className="storefront-order-late-actions">
            {contactUrl && (
              <a
                href={contactUrl}
                className="storefront-primary-action"
                {...(contactUrl.startsWith('tel:') ? {} : { target: '_blank', rel: 'noreferrer' })}
              >
                {contactUrl.startsWith('tel:') ? (
                  <Phone aria-hidden="true" />
                ) : (
                  <MessageCircle aria-hidden="true" />
                )}
                Falar com a loja
              </a>
            )}
            <Link href={href} aria-label={`Acompanhar pedido ${order.orderNumber}`}>
              Acompanhar
            </Link>
          </div>
        </>
      )}
      <Link
        href={href}
        className="storefront-order-card-items storefront-order-card-open"
        aria-label={`Abrir pedido ${order.orderNumber}`}
      >
        <OrderThumb order={order} />
        <span>
          <span className="storefront-order-card-summary">{orderItemsLabel(order)}</span>
          <OrderMeta>
            {orderDateLabel(createdAt, timeZone)} · {orderModalityLabel(order.modality)}
          </OrderMeta>
        </span>
        <ChevronRight aria-hidden="true" />
      </Link>
    </li>
  );
}

/** Demais pedidos: uma linha com foto, itens, data e valor. */
export function CompactOrderCard({
  order,
  createdAt,
  timeZone,
  showStatus = false,
  open,
  action,
}: {
  order: CustomerOrderSummaryDTO;
  createdAt: string;
  timeZone: string;
  showStatus?: boolean;
  /** Abre o pedido ao tocar em qualquer parte do cartão. */
  open: { href: string } | { onClick: () => void } | null;
  action?: ReactNode;
}) {
  const cancelled = order.status === 'CANCELLED';
  const label = `${showStatus ? 'Abrir' : 'Detalhes do'} pedido ${order.orderNumber}`;
  const items = orderItemsLabel(order);
  return (
    <li className="storefront-order-card is-compact" data-order-number={order.orderNumber}>
      <OrderThumb order={order} />
      <div className="storefront-order-card-copy">
        {!open ? (
          <span className="storefront-order-card-summary">{items}</span>
        ) : 'href' in open ? (
          <Link
            href={open.href}
            className="storefront-order-card-summary storefront-order-card-open"
            aria-label={label}
          >
            {items}
          </Link>
        ) : (
          <button
            type="button"
            onClick={open.onClick}
            className="storefront-order-card-summary storefront-order-card-open"
            aria-label={label}
          >
            {items}
          </button>
        )}
        {(cancelled || showStatus) && (
          <span className={cn('storefront-order-card-state', cancelled && 'is-cancelled')}>
            {orderStatusLabel(order)}
          </span>
        )}
        <OrderMeta>
          {orderDateLabel(createdAt, timeZone)}
          {order.totalCents ? ` · ${formatCurrency(order.totalCents)}` : ''}
        </OrderMeta>
      </div>
      {action}
    </li>
  );
}
