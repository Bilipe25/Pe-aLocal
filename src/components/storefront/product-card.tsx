import { Flame, Heart, Plus, Sparkles, Star } from 'lucide-react';

import { ProductCardCartControl } from '@/components/storefront/product-card-cart-control';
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
  /**
   * Visual novo: "+" igual para todos, que vira contador nos produtos simples.
   * Ausente mantém os botões atuais.
   */
  cart?: {
    quantity: number;
    /** Loja sem receber pedidos: o cartão fica só para consulta. */
    closed: boolean;
    onRemove?: () => void;
  };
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
  cart,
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
  // Esgotado mostra um só sinal: o aviso "Esgotado", sem selo nem botão de ação.
  const showHighlight = showBadges && !isSoldOut;
  // Na vitrine "Destaques" o título da seção já diz que é destaque.
  const showFeaturedBadge = isFeatured && resolvedVariant !== 'featured';
  const quantityInCart = cart?.quantity ?? 0;
  const isCounting = Boolean(cart?.onRemove) && !cart?.closed && !isSoldOut && quantityInCart > 0;
  // Com contador, o número já aparece nele; nos demais, vira texto ao lado do preço.
  const inCartLabel = quantityInCart > 0 && !isCounting ? `${quantityInCart} na sacola` : null;

  return (
    <article
      id={id}
      data-product-prefetch-id={prefetchId}
      onPointerEnter={onPrefetchIntent}
      onFocusCapture={onPrefetchIntent}
      className={[
        'storefront-product-card',
        `storefront-product-variant-${resolvedVariant}`,
        isDisabled && 'is-disabled',
        isCounting && 'has-counter',
        cart?.closed && 'is-closed',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <button
        type="button"
        onClick={onClick}
        disabled={isDisabled}
        className="storefront-product-main"
        aria-label={`${isSoldOut ? 'Produto esgotado' : 'Ver produto'}: ${name}${
          inCartLabel ? `, ${inCartLabel}` : ''
        }`}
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
          {showHighlight && highlight === 'BEST_SELLER' ? (
            <span className="storefront-featured-badge storefront-badge-best-seller">
              <Flame aria-hidden="true" />
              Mais pedido
            </span>
          ) : showHighlight && showFeaturedBadge ? (
            <span className="storefront-featured-badge">
              <Star aria-hidden="true" />
              Destaque
            </span>
          ) : showHighlight && highlight === 'NEW' ? (
            <span className="storefront-featured-badge storefront-badge-new">
              <Sparkles aria-hidden="true" />
              Novo
            </span>
          ) : null}
          {isSoldOut && <span className="storefront-sold-out">Esgotado</span>}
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
            {inCartLabel && <span className="storefront-product-in-cart">{inCartLabel}</span>}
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

      {/* "+" só quando adiciona direto; se abre as opções, o botão diz "Opções". */}
      {isSoldOut || cart?.closed ? null : cart ? (
        <ProductCardCartControl
          name={name}
          quantity={quantityInCart}
          onAdd={onQuickAdd ?? onClick}
          onRemove={cart.onRemove}
        />
      ) : onQuickAdd ? (
        <button
          type="button"
          onClick={onQuickAdd}
          disabled={isDisabled}
          className="storefront-product-add"
          aria-label={`Adicionar ${name} à sacola`}
        >
          <Plus aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          onClick={onClick}
          disabled={isDisabled}
          className="storefront-product-add is-options"
          aria-label={`Ver opções de ${name}`}
        >
          Opções
        </button>
      )}
    </article>
  );
}
