import { Banknote, ChevronDown, CreditCard, MapPin, QrCode, Store } from 'lucide-react';

import { ProductImage } from '@/components/storefront/product-image';
import { formatCurrency } from '@/lib/utils';

interface OrderDetailsItem {
  id: string;
  productName: string;
  quantity: number;
  notes: string | null;
  itemTotal: number;
  imageUrl: string | null;
  imageAssetId: string | null;
  options: { optionName: string }[];
}

/** Detalhes do pedido no visual novo: onde, como paga e, recolhidos, os itens. */
export function OrderDetailsCard({
  modality,
  place,
  mapHref,
  paymentMethod,
  payment,
  items,
  subtotal,
  deliveryFee,
  discounts,
  total,
}: {
  modality: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  place: string;
  mapHref?: string | null;
  paymentMethod: string;
  payment: string;
  items: OrderDetailsItem[];
  subtotal: number;
  deliveryFee: number;
  discounts: { key: string; label: string; amount: number }[];
  total: number;
}) {
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const PlaceIcon = modality === 'DELIVERY' ? MapPin : Store;
  const PaymentIcon =
    paymentMethod === 'PIX' ? QrCode : paymentMethod === 'CASH' ? Banknote : CreditCard;

  return (
    <section className="storefront-tracking-card" aria-labelledby="order-details-title">
      <h2 id="order-details-title" className="storefront-tracking-card-title">
        Detalhes
      </h2>
      <ul className="storefront-order-facts">
        <li>
          <PlaceIcon aria-hidden="true" />
          <div>
            <p>{place}</p>
            {mapHref && (
              <a href={mapHref} target="_blank" rel="noreferrer">
                Abrir no mapa
              </a>
            )}
          </div>
        </li>
        <li>
          <PaymentIcon aria-hidden="true" />
          <p>{payment}</p>
        </li>
      </ul>
      <details className="storefront-order-items">
        <summary>
          <span className="storefront-order-thumbs" aria-hidden="true">
            {items.slice(0, 3).map((item) => (
              <ProductImage
                key={item.id}
                name={item.productName}
                imageUrl={item.imageUrl}
                imageAssetId={item.imageAssetId}
                sizes="32px"
                width={96}
              />
            ))}
          </span>
          <span className="storefront-order-items-copy">
            <strong>
              {itemCount} {itemCount === 1 ? 'item' : 'itens'}
            </strong>
            {modality === 'DELIVERY' && (
              <span>{deliveryFee > 0 ? 'com entrega' : 'entrega grátis'}</span>
            )}
          </span>
          <strong>{formatCurrency(total)}</strong>
          <ChevronDown aria-hidden="true" />
        </summary>
        <div className="storefront-tracking-items">
          {items.map((item) => (
            <div key={item.id} className="storefront-tracking-item">
              <div className="storefront-tracking-item-info">
                <span className="storefront-tracking-item-name">
                  {item.quantity}× {item.productName}
                </span>
                {item.options.length > 0 && (
                  <p className="storefront-tracking-item-options">
                    {item.options.map((option) => option.optionName).join(' · ')}
                  </p>
                )}
                {item.notes && <p className="storefront-tracking-item-notes">“{item.notes}”</p>}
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
            <span>{formatCurrency(subtotal)}</span>
          </div>
          {deliveryFee > 0 && (
            <div className="storefront-tracking-total-row">
              <span>Entrega</span>
              <span>{formatCurrency(deliveryFee)}</span>
            </div>
          )}
          {discounts.map((discount) => (
            <div key={discount.key} className="storefront-tracking-total-row">
              <span>{discount.label}</span>
              <span>− {formatCurrency(discount.amount)}</span>
            </div>
          ))}
          <div className="storefront-tracking-total-row is-grand-total">
            <span>Total</span>
            <span className="storefront-tracking-grand-total">{formatCurrency(total)}</span>
          </div>
        </div>
      </details>
    </section>
  );
}
