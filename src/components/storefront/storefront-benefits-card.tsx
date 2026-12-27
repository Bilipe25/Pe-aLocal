'use client';

import { Check, ChevronRight, Gift, Heart, Ticket } from 'lucide-react';
import Link from 'next/link';
import { Suspense, use, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { ProductImage } from '@/components/storefront/product-image';
import { useOptionalStorefrontClientState } from '@/components/storefront/storefront-client-state-provider';
import { StorefrontSkeletonLine } from '@/components/storefront/storefront-tab-loading';
import { savedOrdersNote } from '@/features/storefront/benefits';
import { useCartStore } from '@/stores/cart-store';
import { useFavoritesStore } from '@/stores/favorites-store';
import type { PublicStoreCouponDto } from '@/types/storefront';

/** Até esta meta, cada pedido vira uma bolinha; acima dela, uma barra. */
const MAX_STAMPS = 10;
const MAX_FAVORITES_LOOKUP = 50;

export interface StorefrontLoyaltyProgress {
  /** A loja pausou: o que o cliente juntou aparece como guardado. */
  paused?: boolean;
  /** `null` quando não há progresso a mostrar e só restam prêmios a usar. */
  cycle: {
    progress: number;
    requiredOrders: number;
    rewardLabel: string;
    /** Só existe quando a loja pede um valor mínimo para o pedido valer ponto. */
    earningNote?: string | null;
  } | null;
  availableRewards: number;
  nearestExpiryLabel: string | null;
}

export type Streamed<T> = T | Promise<T>;

export function useStreamedValue<T>(value: Streamed<T>): T {
  return value instanceof Promise ? use(value) : value;
}

function RowLoading({ label }: { label: string }) {
  return (
    <div className="storefront-shop-row" role="status" aria-live="off">
      <span className="sr-only">{label}</span>
      <span className="storefront-shop-row-copy" aria-hidden="true">
        <StorefrontSkeletonLine width="60%" />
        <StorefrontSkeletonLine width="80%" />
      </span>
    </div>
  );
}

function LoyaltyRows({
  loyalty,
  href,
}: {
  loyalty: Streamed<StorefrontLoyaltyProgress | null>;
  href: string;
}) {
  const state = useStreamedValue(loyalty);
  if (!state) return null;
  const { cycle, availableRewards, paused } = state;
  const note = cycle && (paused ? savedOrdersNote(cycle.progress) : cycle.earningNote);
  const missing = cycle ? Math.max(0, cycle.requiredOrders - cycle.progress) : 0;

  return (
    <>
      {availableRewards > 0 && (
        <Link href={href} className="storefront-shop-row">
          <Gift className="storefront-shop-row-icon is-highlight" aria-hidden="true" />
          <span className="storefront-shop-row-copy">
            <strong>
              {availableRewards === 1
                ? 'Você ganhou um prêmio'
                : `Você tem ${availableRewards} prêmios`}
            </strong>
            <span>
              Use ao finalizar o pedido
              {state.nearestExpiryLabel ? ` · até ${state.nearestExpiryLabel}` : ''}
            </span>
          </span>
          <ChevronRight className="storefront-shop-chevron" aria-hidden="true" />
        </Link>
      )}
      {cycle && (
        <Link href={href} className="storefront-shop-loyalty">
          <span className="storefront-shop-loyalty-heading">
            <span className="storefront-shop-loyalty-missing">
              {paused ? (
                <strong>Fidelidade pausada pela loja</strong>
              ) : (
                <>
                  {missing === 1 ? 'Falta ' : 'Faltam '}
                  <strong>
                    {missing} {missing === 1 ? 'pedido' : 'pedidos'}
                  </strong>{' '}
                  para {cycle.rewardLabel}
                </>
              )}
            </span>
            <span className="storefront-shop-loyalty-count">
              {cycle.progress} de {cycle.requiredOrders}
              <span className="sr-only"> pedidos concluídos</span>
            </span>
          </span>
          {cycle.requiredOrders <= MAX_STAMPS ? (
            <span
              className="storefront-shop-stamps"
              style={{ '--stamps': cycle.requiredOrders } as React.CSSProperties}
              aria-hidden="true"
            >
              {Array.from({ length: cycle.requiredOrders }, (_, index) => (
                <span key={index} data-earned={index < cycle.progress ? '' : undefined}>
                  {index < cycle.progress ? (
                    <Check />
                  ) : index === cycle.requiredOrders - 1 ? (
                    <Gift />
                  ) : null}
                </span>
              ))}
            </span>
          ) : (
            <span className="storefront-shop-progress" aria-hidden="true">
              <span style={{ width: `${(cycle.progress / cycle.requiredOrders) * 100}%` }} />
            </span>
          )}
          {note && <span className="storefront-shop-loyalty-note">{note}</span>}
        </Link>
      )}
    </>
  );
}

function CouponRows({ coupons }: { coupons: Streamed<PublicStoreCouponDto[]> }) {
  const available = useStreamedValue(coupons);
  const appliedCode = useCartStore((state) => state.couponCode);
  const cartIsEmpty = useCartStore((state) => state.items.length === 0);
  const setCouponCode = useCartStore((state) => state.setCouponCode);

  return available.map((coupon) => {
    const applied = appliedCode?.toUpperCase() === coupon.code.toUpperCase();
    return (
      <div key={coupon.code} className="storefront-shop-row">
        <Ticket className="storefront-shop-row-icon" aria-hidden="true" />
        <span className="storefront-shop-row-copy">
          <strong>{coupon.title}</strong>
          <span>{coupon.detail}</span>
        </span>
        <button
          type="button"
          className={`storefront-shop-use ${applied ? 'is-applied' : ''}`}
          aria-disabled={applied || undefined}
          aria-label={
            applied
              ? `${coupon.title}: cupom já está na sacola`
              : `Usar cupom de ${coupon.title} na sacola`
          }
          onClick={() => {
            if (applied) return;
            setCouponCode(coupon.code);
            // O desconto só é confirmado pelo servidor, ao calcular a sacola.
            toast.success(
              cartIsEmpty
                ? 'Cupom guardado. Agora é só escolher seus itens.'
                : 'Cupom colocado na sacola.',
            );
          }}
        >
          {applied ? (
            <>
              <Check aria-hidden="true" />
              Na sacola
            </>
          ) : (
            'Usar'
          )}
        </button>
      </div>
    );
  });
}

interface FavoritesPreview {
  key: string;
  count: number;
  thumbnails: { id: string; name: string; imageUrl: string | null; imageAssetId: string | null }[];
}

function FavoritesRow({ storeId, storeSlug }: { storeId: string; storeSlug: string }) {
  const shellState = useOptionalStorefrontClientState();
  const shellManagesStore = shellState?.storeId === storeId;
  const favoritesStoreId = useFavoritesStore((state) => state.storeId);
  const productIds = useFavoritesStore((state) => state.productIds);
  const setStore = useFavoritesStore((state) => state.setStore);
  const hydrated = favoritesStoreId === storeId;
  const lookupKey = hydrated
    ? [...productIds].reverse().slice(0, MAX_FAVORITES_LOOKUP).join(',')
    : '';
  const [preview, setPreview] = useState<FavoritesPreview | null>(null);

  useEffect(() => {
    if (shellManagesStore) return;
    setStore(storeId, []);
  }, [setStore, shellManagesStore, storeId]);

  useEffect(() => {
    if (!lookupKey) return;
    const controller = new AbortController();
    void fetch(
      `/api/storefront/${encodeURIComponent(storeSlug)}/favorites?ids=${encodeURIComponent(lookupKey)}`,
      { signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as Omit<FavoritesPreview, 'key'>;
        setPreview({ ...data, key: lookupKey });
      })
      // Sem internet a linha continua útil, só sem as fotos.
      .catch(() => undefined);
    return () => controller.abort();
  }, [lookupKey, storeSlug]);

  const current = preview?.key === lookupKey ? preview : null;
  // Produto que saiu do cardápio não conta: o número bate com a lista aberta.
  const count =
    current && productIds.length <= MAX_FAVORITES_LOOKUP ? current.count : productIds.length;

  if (hydrated && productIds.length === 0) {
    return (
      <div className="storefront-shop-row">
        <Heart className="storefront-shop-row-icon" aria-hidden="true" />
        <span className="storefront-shop-row-copy">
          <strong>Favoritos</strong>
          <span>Toque no coração de um lanche para salvar aqui</span>
        </span>
      </div>
    );
  }

  return (
    <Link href={`/${storeSlug}/favorites`} className="storefront-shop-row">
      <Heart className="storefront-shop-row-icon" aria-hidden="true" />
      <span className="storefront-shop-row-copy">
        <strong>Favoritos</strong>
        <span>
          {!hydrated
            ? 'Seus produtos salvos'
            : count === 0
              ? 'Nenhum disponível no cardápio agora'
              : count === 1
                ? '1 produto salvo'
                : `${count} produtos salvos`}
        </span>
      </span>
      {current && current.thumbnails.length > 0 && (
        <span className="storefront-shop-thumbs" aria-hidden="true">
          {current.thumbnails.map((product) => (
            <span key={product.id}>
              <ProductImage
                name={product.name}
                imageUrl={product.imageUrl}
                imageAssetId={product.imageAssetId}
                sizes="40px"
                width={96}
              />
            </span>
          ))}
        </span>
      )}
      <ChevronRight className="storefront-shop-chevron" aria-hidden="true" />
    </Link>
  );
}

/** "Seus benefícios": fidelidade, cupons divulgados e favoritos num cartão só. */
export function StorefrontBenefitsCard({
  storeId,
  storeSlug,
  loyalty,
  coupons,
}: {
  storeId: string;
  storeSlug: string;
  /** Só chega para quem entrou na conta; para os demais é `null`. */
  loyalty: Streamed<StorefrontLoyaltyProgress | null>;
  coupons: Streamed<PublicStoreCouponDto[]>;
}) {
  return (
    <section aria-labelledby="shop-benefits">
      <h2 id="shop-benefits" className="storefront-shop-heading">
        Seus benefícios
      </h2>
      <div className="storefront-shop-card">
        <Suspense fallback={null}>
          <LoyaltyRows loyalty={loyalty} href={`/${storeSlug}/loyalty`} />
        </Suspense>
        <Suspense fallback={<RowLoading label="Carregando cupons…" />}>
          <CouponRows coupons={coupons} />
        </Suspense>
        <FavoritesRow storeId={storeId} storeSlug={storeSlug} />
      </div>
    </section>
  );
}
