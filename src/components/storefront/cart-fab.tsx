'use client';

import { ShoppingBag } from 'lucide-react';
import Link from 'next/link';
import { type ComponentProps, type MouseEvent, useEffect, useRef, useState } from 'react';

import { cn, formatCurrency } from '@/lib/utils';
import {
  selectCartCouponCode,
  selectCartItemCount,
  selectCartStoreId,
  selectCartStoreSlug,
  selectCartTotal,
  useCartStore,
} from '@/stores/cart-store';

/** Um pouco mais que a animação de saída, em `globals.css`. */
const EXIT_DURATION_MS = 180;

interface CartFabProps {
  storeId: string;
  href?: string;
  /** Abre a sacola em janela; ausente, o link leva à página. */
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void;
  /** A janela abre nesta mesma tela, sem trocar de página. */
  opensHere?: boolean;
  className?: string;
  linkProps?: Partial<ComponentProps<typeof Link>>;
}

/** Barra flutuante da sacola: só existe com itens e é o caminho até ela no celular. */
export function CartFab({
  storeId,
  href,
  onOpen,
  opensHere = Boolean(onOpen),
  className,
  linkProps,
}: CartFabProps) {
  const activeStoreId = useCartStore(selectCartStoreId);
  const storeSlug = useCartStore(selectCartStoreSlug);
  const count = useCartStore(selectCartItemCount);
  const total = useCartStore(selectCartTotal);
  const hasCoupon = useCartStore((state) => Boolean(selectCartCouponCode(state)));
  const visible = activeStoreId === storeId && count > 0 && Boolean(storeSlug);

  // Ao esvaziar, a barra desce com o último conteúdo em vez de sumir de repente.
  const [last, setLast] = useState<{ count: number; total: number } | null>(null);
  if (visible && (last?.count !== count || last.total !== total)) setLast({ count, total });
  useEffect(() => {
    if (visible || !last) return;
    const timer = window.setTimeout(() => setLast(null), EXIT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [last, visible]);

  const previousCountRef = useRef(count);
  const [bumpKey, setBumpKey] = useState(0);
  useEffect(() => {
    // Só "pula" quando entra item: tirar da sacola não merece comemoração.
    if (count > previousCountRef.current) setBumpKey((key) => key + 1);
    previousCountRef.current = count;
  }, [count]);

  const shown = visible ? { count, total } : last;
  if (!shown) return null;

  return (
    <div
      className={cn('storefront-cart-fab', !visible && 'is-leaving', className)}
      aria-hidden={!visible || undefined}
      inert={!visible}
    >
      <Link
        {...linkProps}
        href={href ?? `/${storeSlug}/cart`}
        className="storefront-cart-fab-link"
        aria-label={`Ver sacola com ${shown.count} ${shown.count === 1 ? 'item' : 'itens'}${
          hasCoupon ? ', cupom aplicado' : `, total ${formatCurrency(shown.total)}`
        }`}
        aria-haspopup={opensHere ? 'dialog' : undefined}
        data-no-progress={opensHere || undefined}
        onClick={onOpen}
      >
        <span key={bumpKey} className={cn('storefront-cart-fab-icon', bumpKey > 0 && 'is-bumping')}>
          <ShoppingBag aria-hidden="true" />
          <span key={shown.count} className="storefront-cart-count" aria-hidden="true">
            {shown.count > 99 ? '99+' : shown.count}
          </span>
        </span>
        <strong>Ver sacola</strong>
        {/* O total daqui não conhece o desconto: com cupom, o valor certo está na sacola. */}
        <span className="storefront-cart-fab-total">
          {hasCoupon ? 'com cupom' : formatCurrency(shown.total)}
        </span>
      </Link>
    </div>
  );
}
