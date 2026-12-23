import { RotateCcw, ShoppingBag } from 'lucide-react';

import { ProductImage } from '@/components/storefront/product-image';
import {
  REPEAT_ORDER_BUSY_LABEL,
  REPEAT_ORDER_LABEL,
} from '@/components/storefront/use-repeat-order';
import type { PublicRecentOrderDto } from '@/types/storefront';

interface RepeatOrderCardProps {
  orderNumber: number;
  items: ReadonlyArray<{ productName: string; quantity: number }>;
  extraItemsCount?: number;
  /** Linha de apoio: total do pedido ou quantas vezes ele se repetiu. */
  detail: string;
  thumbnails?: PublicRecentOrderDto['thumbnails'];
  busy: boolean;
  disabled: boolean;
  onRepeat: () => void;
}

/** Atalho de recompra do visual novo: resumo em uma linha e um botão largo. */
export function RepeatOrderCard({
  orderNumber,
  items,
  extraItemsCount = 0,
  detail,
  thumbnails = [],
  busy,
  disabled,
  onRepeat,
}: RepeatOrderCardProps) {
  const summary = [
    ...items.map((item) => `${item.quantity}× ${item.productName}`),
    ...(extraItemsCount > 0
      ? [`+${extraItemsCount} ${extraItemsCount === 1 ? 'item' : 'itens'}`]
      : []),
  ].join(' · ');

  return (
    <article className="storefront-repeat-card">
      <div className="storefront-repeat-card-top">
        <div className="storefront-repeat-card-media" aria-hidden="true">
          {thumbnails.length > 0 ? (
            thumbnails
              .slice(0, 2)
              .map((thumbnail, index) => (
                <ProductImage
                  key={`${thumbnail.productName}-${index}`}
                  name={thumbnail.productName}
                  imageUrl={thumbnail.imageUrl}
                  imageAssetId={thumbnail.imageAssetId}
                  sizes="40px"
                  width={40}
                  fallback={<ShoppingBag />}
                />
              ))
          ) : (
            <span className="storefront-repeat-card-icon">
              <ShoppingBag />
            </span>
          )}
        </div>
        <div className="storefront-repeat-card-copy">
          <h3>{summary}</h3>
          <p>{detail}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onRepeat}
        disabled={disabled}
        aria-label={`${REPEAT_ORDER_LABEL}: pedido ${orderNumber}`}
      >
        <RotateCcw aria-hidden="true" />
        {busy ? REPEAT_ORDER_BUSY_LABEL : REPEAT_ORDER_LABEL}
      </button>
    </article>
  );
}
