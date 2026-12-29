'use client';
import { recordBannerTap } from './banner-events';
import { CouponFace, LiveCoupon, type CouponContext } from './menu-coupon';
import { Clock3 } from 'lucide-react';
import { useRef, useState, type CSSProperties } from 'react';
import type { MenuCard } from '@/domain/banners/menu-batch';
import type { PublicStorefrontProductSummaryDto as Product } from '@/types/storefront';
import { contrastRatio } from '@/features/customization/domain/contrast';
import { formatCurrency } from '@/lib/utils';
import { ProductImage } from './product-image';
import './menu-banners.css';

export function bannerColors(color: string) {
  const mix = (factor: number, base: number) =>
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(parseInt(color.slice(i, i + 2), 16) * factor + base * (1 - factor))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  const strong = mix(0.78, 0);
  return {
    strong,
    ink: contrastRatio('#ffffff', strong) >= 4.5 ? '#ffffff' : '#000000',
    soft: mix(0.15, 255),
    accent: mix(0.42, 0),
  };
}

export function BannerCard({
  card,
  product,
  color,
  onOpen,
  coupon,
}: {
  coupon?: CouponContext;
  card: MenuCard;
  product?: Product;
  color: string;
  onOpen?: () => void;
}) {
  const { strong, ink, soft, accent } = bannerColors(color);
  if (card.kind === 'COUPON') {
    const colors = { strong, ink, soft, accent };
    return coupon ? (
      <LiveCoupon card={card} colors={colors} context={coupon} />
    ) : (
      <CouponFace card={card} colors={colors} />
    );
  }
  if (card.kind === 'NOTICE')
    return (
      <article
        onClick={
          coupon
            ? () => recordBannerTap(coupon.storeSlug, coupon.scope, card, !!coupon.tableCart)
            : undefined
        }
        className="mb-card mb-notice"
        style={{ background: soft, color: accent }}
      >
        <span className="mb-icon">
          <Clock3 size={22} aria-hidden />
        </span>
        <span className="mb-copy">
          <strong>{card.title}</strong>
          <span>{card.subtitle}</span>
        </span>
      </article>
    );
  const sale = card.kind === 'OFFER';
  const content = (
    <>
      <span className="mb-copy">
        <span className="mb-label" style={sale ? undefined : { color: accent }}>
          {card.label}
        </span>
        <strong>{card.title}</strong>
        <span className="mb-price">
          {card.from && <small>A partir de </small>}
          {formatCurrency(card.price)}
          {card.previous !== null && (
            <del>
              <span className="sr-only">Antes </span>
              {formatCurrency(card.previous)}
            </del>
          )}
        </span>
      </span>
      {product && (product.imageAssetId || product.imageUrl) && (
        <span className="mb-photo">
          <ProductImage
            name={product.name}
            imageAssetId={product.imageAssetId}
            imageUrl={product.imageUrl}
            sizes="(max-width: 480px) 32vw, 180px"
            width={192}
            loading="eager"
            fallback={<></>}
          />
        </span>
      )}
    </>
  );
  const style = sale
    ? { background: strong, color: ink }
    : { background: '#fff', color: '#211d18', border: '1px solid #ded9d0' };
  return onOpen ? (
    <button type="button" className="mb-card" style={style} onClick={onOpen}>
      {content}
    </button>
  ) : (
    <div className="mb-card" style={style}>
      {content}
    </div>
  );
}

export function MenuBanners({
  cards,
  products,
  color,
  showImages,
  onOpen,
  coupon,
}: {
  coupon?: CouponContext;
  cards: MenuCard[];
  products: ReadonlyMap<string, Product>;
  color: string;
  showImages: boolean;
  onOpen: (card: Exclude<MenuCard, { kind: 'NOTICE' | 'COUPON' }>) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  if (!cards.length) return null;
  const go = (index: number) => {
    const el = track.current;
    if (!el) return;
    const next = Math.max(0, Math.min(index, cards.length - 1));
    el.scrollTo({
      left: next * ((el.scrollWidth - el.clientWidth) / (cards.length - 1)),
      behavior: 'instant',
    });
    setActive(next);
  };
  return (
    <section
      className="mb-rail"
      aria-label="Banners da loja"
      style={{ '--mb-accent': bannerColors(color).accent } as CSSProperties}
    >
      <div
        className="mb-track"
        ref={track}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollWidth > el.clientWidth)
            setActive(
              Math.round((el.scrollLeft * (cards.length - 1)) / (el.scrollWidth - el.clientWidth)),
            );
        }}
        onKeyDown={(e) => {
          if (cards.length > 1 && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
            e.preventDefault();
            go(active + (e.key === 'ArrowRight' ? 1 : -1));
          }
        }}
      >
        {cards.map((card) => (
          <BannerCard
            key={card.id}
            card={card}
            coupon={coupon}
            color={color}
            product={
              showImages && card.kind !== 'NOTICE' && card.kind !== 'COUPON'
                ? products.get(card.productId)
                : undefined
            }
            onOpen={
              card.kind === 'NOTICE' || card.kind === 'COUPON' ? undefined : () => onOpen(card)
            }
          />
        ))}
      </div>
      {cards.length > 1 && (
        <div className="mb-dots">
          {cards.map((card, i) => (
            <button
              type="button"
              key={card.id}
              aria-current={i === active ? 'true' : undefined}
              aria-label={`Banner ${i + 1} de ${cards.length}: ${card.title}`}
              onClick={() => go(i)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
