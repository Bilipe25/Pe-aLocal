import { Ban, Flame, Heart, Plus, Sparkles, Star } from 'lucide-react';

import { ProductImage } from '@/components/storefront/product-image';
import { ProductTags } from '@/components/storefront/product-tags';
import type { ProductTag } from '@/domain/catalog/product-tags';
import { useFavoriteFeedback } from '@/hooks/use-favorite-feedback';
import { formatCurrency } from '@/lib/utils';

export type ProductCardVariant = 'featured' | 'horizontal' | 'compact';

interface ProductCardProps {
  id?: string;
  name: string;
  description: string | null;
  basePrice: number;
  /** Menor preço com os sabores obrigatórios; maior que basePrice vira "a partir de". */
  startingPrice?: number;
  promotionalPrice?: number;
  isFeatured: boolean;
  highlight?: 'BEST_SELLER' | 'NEW' | null;
  isSoldOut: boolean;
  imageUrl: string | null;
  imageAssetId: string | null;
  onClick: () => void;
  /** Produto sem opções: o "+" adiciona direto em vez de abrir os detalhes. */
  onQuickAdd?: () => void;
  prefetchId?: string;
  onPrefetchIntent?: () => void;
  disabled?: boolean;
  showImage: boolean;
  showBadges: boolean;
  variant?: ProductCardVariant;
  presentation?: 'LIST' | 'GRID';
  isFavorite?: boolean;
  onFavoriteToggle?: () => void;
  tags?: readonly ProductTag[];
  servesPeople?: number | null;
}

export function ProductCard({
  id,
  name,
  description,
  basePrice,
  startingPrice,
  promotionalPrice,
  isFeatured,
  highlight = null,
  isSoldOut,
  imageUrl,
  imageAssetId,
  onClick,
  onQuickAdd,
  prefetchId,
  onPrefetchIntent,
  disabled,
  showImage,
  showBadges,
  variant,
  presentation,
  isFavorite = false,
  onFavoriteToggle,
  tags,
  servesPeople,
}: ProductCardProps) {
  const isDisabled = disabled || isSoldOut;
  const hasPromotion = promotionalPrice !== undefined && promotionalPrice < basePrice;
  const showsStartingPrice =
    !hasPromotion && startingPrice !== undefined && startingPrice > basePrice;
  const resolvedVariant =
    variant ?? (presentation === 'GRID' ? ('compact' as const) : ('horizontal' as const));
  const imageSizes =
    resolvedVariant === 'horizontal'
      ? '(max-width: 639px) 104px, 128px'
      : resolvedVariant === 'featured'
        ? '(max-width: 639px) 48vw, 13.5rem'
        : '(max-width: 479px) calc(50vw - 1.5rem), 240px';
  const imageWidth = resolvedVariant === 'horizontal' ? 192 : 384;
  const favoriteFeedback = useFavoriteFeedback(isFavorite);

  return (
    <article
      id={id}
      data-product-prefetch-id={prefetchId}
      onPointerEnter={onPrefetchIntent}
      onFocusCapture={onPrefetchIntent}
      className={`storefront-product-card storefront-product-variant-${resolvedVariant} ${
        isDisabled ? 'is-disabled' : ''
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        disabled={isDisabled}
        className="storefront-product-main"
        aria-label={`${isSoldOut ? 'Produto esgotado' : 'Ver produto'}: ${name}`}
      >
        {showImage && (
          <ProductImage
            name={name}
            imageUrl={imageUrl}
            imageAssetId={imageAssetId}
            sizes={imageSizes}
            width={imageWidth}
          />
        )}

        <span className="storefront-product-copy">
          <span className="storefront-product-heading">
            <h3 className="storefront-product-name">{name}</h3>
          </span>
          {showBadges && highlight === 'BEST_SELLER' ? (
            <span className="storefront-featured-badge storefront-badge-best-seller">
              <Flame aria-hidden="true" />
              Mais pedido
            </span>
          ) : showBadges && isFeatured ? (
            <span className="storefront-featured-badge">
              <Star aria-hidden="true" />
              Destaque
            </span>
          ) : showBadges && highlight === 'NEW' ? (
            <span className="storefront-featured-badge storefront-badge-new">
              <Sparkles aria-hidden="true" />
              Novo
            </span>
          ) : null}
          {showBadges && isSoldOut && (
            <span className="storefront-sold-out">
              <Ban aria-hidden="true" /> Esgotado
            </span>
          )}
          {description && <span className="storefront-product-description">{description}</span>}
          {showBadges ? <ProductTags tags={tags} servesPeople={servesPeople} /> : null}
          <span className="storefront-product-prices">
            {hasPromotion && (
              <span className="storefront-price-previous">
                <span className="sr-only">Preço anterior: </span>
                {formatCurrency(basePrice)}
              </span>
            )}
            <span className="storefront-product-price">
              {hasPromotion && <span className="sr-only">Preço da oferta: </span>}
              {showsStartingPrice && <span className="storefront-price-from">a partir de </span>}
              {formatCurrency(
                hasPromotion ? promotionalPrice : showsStartingPrice ? startingPrice : basePrice,
              )}
            </span>
          </span>
        </span>
      </button>

      {onFavoriteToggle && (
        <button
          type="button"
          onClick={() => {
            favoriteFeedback.trigger();
            onFavoriteToggle();
          }}
          className={`storefront-product-favorite ${isFavorite ? 'is-active' : ''} ${favoriteFeedback.isPulsing ? 'is-pulsing' : ''}`}
          aria-label={isFavorite ? `Remover ${name} dos favoritos` : `Favoritar ${name}`}
          aria-pressed={isFavorite}
          data-favorite={isFavorite ? 'true' : 'false'}
        >
          <Heart aria-hidden="true" />
          <span className="sr-only">{isFavorite ? 'Favorito' : 'Favoritar'}</span>
        </button>
      )}

      <button
        type="button"
        onClick={onQuickAdd ?? onClick}
        disabled={isDisabled}
        className="storefront-product-add"
        aria-label={
          isSoldOut
            ? `${name} está esgotado`
            : onQuickAdd
              ? `Adicionar ${name} à sacola`
              : `Ver opções de ${name}`
        }
      >
        {isSoldOut ? <Ban aria-hidden="true" /> : <Plus aria-hidden="true" />}
      </button>
    </article>
  );
}
