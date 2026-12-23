'use client';

import { BookOpen, CircleEllipsis, ReceiptText, ShoppingBag } from 'lucide-react';
import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import { type MouseEvent, useCallback, useEffect, useRef, useState } from 'react';

import { formatCurrency } from '@/lib/utils';
import { useIntentPrefetch } from '@/lib/navigation/use-intent-prefetch';
import { storefrontCartHref } from '@/features/storefront/cart-window';
import { openCartWindow } from '@/lib/navigation/cart-window';
import {
  selectCartCouponCode,
  selectCartItemCount,
  selectCartStoreId,
  selectCartTotal,
  useCartStore,
} from '@/stores/cart-store';
import { usePublicOrderHistoryStore } from '@/stores/public-order-history-store';

interface StorefrontBottomNavProps {
  storeId: string;
  storeSlug: string;
}

type StorefrontNavKey = 'catalog' | 'cart' | 'order' | 'more';

export function resolveStorefrontNavKey(
  pathname: string,
  storeSlug: string,
): StorefrontNavKey | null {
  const catalogPath = `/${storeSlug}`;
  if (pathname === catalogPath || pathname === `${catalogPath}/`) return 'catalog';
  if (pathname === `${catalogPath}/cart` || pathname === `${catalogPath}/checkout`) return 'cart';
  if (pathname === `${catalogPath}/orders` || pathname.startsWith(`${catalogPath}/order/`)) {
    return 'order';
  }
  if (
    pathname === `${catalogPath}/mais` ||
    pathname.startsWith(`${catalogPath}/mais/`) ||
    pathname === `${catalogPath}/favorites` ||
    pathname.startsWith(`${catalogPath}/favorites/`) ||
    pathname === `${catalogPath}/account` ||
    pathname.startsWith(`${catalogPath}/account/`)
  ) {
    return 'more';
  }
  return null;
}

function StorefrontNavItemContent({
  active,
  cartItemCount,
  cartTotal,
  hasOrders,
  hideCartTotal,
  icon: Icon,
  itemKey,
  label,
  onPendingChange,
}: {
  active: boolean;
  cartItemCount: number;
  cartTotal: number;
  hasOrders: boolean;
  hideCartTotal: boolean;
  icon: typeof BookOpen;
  itemKey: StorefrontNavKey;
  label: string;
  onPendingChange: (key: StorefrontNavKey, pending: boolean) => void;
}) {
  const { pending } = useLinkStatus();
  const isFilledCart = itemKey === 'cart' && cartItemCount > 0;
  // A aba "pula" quando entra item: é o retorno de "adicionado" no celular.
  const previousCountRef = useRef(cartItemCount);
  const [bumpKey, setBumpKey] = useState(0);

  useEffect(() => {
    onPendingChange(itemKey, pending);
  }, [itemKey, onPendingChange, pending]);

  useEffect(() => {
    if (itemKey === 'cart' && cartItemCount > previousCountRef.current) {
      setBumpKey((key) => key + 1);
    }
    previousCountRef.current = cartItemCount;
  }, [cartItemCount, itemKey]);

  return (
    <span
      className={`storefront-bottom-nav-item ${active || pending ? 'is-active' : ''} ${pending ? 'is-pending' : ''} ${isFilledCart ? 'has-cart' : ''}`}
    >
      <span
        key={bumpKey}
        className={`storefront-bottom-nav-icon ${bumpKey > 0 ? 'is-bumping' : ''}`}
      >
        <Icon aria-hidden="true" />
        {itemKey === 'cart' && cartItemCount > 0 && (
          <span className="storefront-bottom-nav-badge" aria-hidden="true">
            {cartItemCount > 99 ? '99+' : cartItemCount}
          </span>
        )}
        {itemKey === 'order' && hasOrders && (
          <span className="storefront-bottom-nav-indicator" aria-hidden="true" />
        )}
      </span>
      {/* Com itens, a aba mostra o total: substitui a barra "Ver sacola" no celular. */}
      <span>{label}</span>
      {isFilledCart && !hideCartTotal && (
        <span className="storefront-cart-nav-total">{formatCurrency(cartTotal)}</span>
      )}
      {pending ? (
        <span className="sr-only" role="status" aria-live="polite">
          Abrindo {label}
        </span>
      ) : null}
    </span>
  );
}

export function StorefrontBottomNav({ storeId, storeSlug }: StorefrontBottomNavProps) {
  const [intentHref, setIntentHref] = useState<string | null>(null);
  const prefetchOnIntent = useIntentPrefetch(setIntentHref);
  const pathname = usePathname();
  const activeCartStoreId = useCartStore(selectCartStoreId);
  const cartItemCount = useCartStore(selectCartItemCount);
  const cartTotal = useCartStore(selectCartTotal);

  const hasCoupon = useCartStore((state) => Boolean(selectCartCouponCode(state)));
  const historyOrders = usePublicOrderHistoryStore((state) => state.orders);
  const hasOrders = historyOrders.length > 0;

  const catalogPath = `/${storeSlug}`;
  const cartPath = storefrontCartHref(storeSlug);
  const ordersPath = `${catalogPath}/orders`;
  const morePath = `${catalogPath}/mais`;
  const activeKey = resolveStorefrontNavKey(pathname, storeSlug);
  const [confirmedKey, setConfirmedKey] = useState(activeKey);
  const [pendingKey, setPendingKey] = useState<StorefrontNavKey | null>(null);
  // O total daqui não conhece o desconto do cupom, e na própria sacola ele já está na tela.
  const hideCartTotal = hasCoupon || activeKey === 'cart';
  const scopedCartItemCount = activeCartStoreId === storeId ? cartItemCount : 0;

  // "Cardápio" tocado no próprio cardápio volta ao topo (substitui o botão flutuante).
  const handleCatalogClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (activeKey !== 'catalog' || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  // No cardápio a sacola sobe por cima dele; nas outras abas o link leva até lá.
  const handleCartClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (openCartWindow()) event.preventDefault();
  };

  const handlePendingChange = useCallback((key: StorefrontNavKey, pending: boolean) => {
    setPendingKey((current) => (pending ? key : current === key ? null : current));
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (pendingKey === null) setConfirmedKey(activeKey);
    });
    return () => cancelAnimationFrame(frame);
  }, [activeKey, pendingKey]);

  const navItems = [
    { key: 'catalog' as const, href: catalogPath, label: 'Cardápio', icon: BookOpen },
    { key: 'cart' as const, href: cartPath, label: 'Sacola', icon: ShoppingBag },
    { key: 'order' as const, href: ordersPath, label: 'Pedidos', icon: ReceiptText },
    { key: 'more' as const, href: morePath, label: 'Mais', icon: CircleEllipsis },
  ];

  return (
    <nav className="storefront-bottom-nav" aria-label="Navegação da loja">
      <div className="storefront-bottom-nav-inner" data-nav-items={navItems.length}>
        {navItems.map((item) => {
          const isCartItem = item.key === 'cart';
          const active = activeKey === item.key;
          const confirmed = confirmedKey === item.key;
          const opensWindow = isCartItem;
          const opensHere = opensWindow && activeKey === 'catalog';
          return (
            <Link
              key={item.key}
              href={item.href}
              prefetch={!opensHere && intentHref === item.href ? true : null}
              {...(opensHere ? undefined : prefetchOnIntent(item.href))}
              data-key={item.key}
              className="storefront-bottom-nav-link"
              aria-current={confirmed ? 'page' : undefined}
              aria-label={
                isCartItem && scopedCartItemCount > 0
                  ? `Sacola, ${scopedCartItemCount} ${scopedCartItemCount === 1 ? 'item' : 'itens'}${hideCartTotal ? '' : `, ${formatCurrency(cartTotal)}`}`
                  : item.label
              }
              aria-haspopup={opensHere ? 'dialog' : undefined}
              data-no-progress={opensHere || undefined}
              onClick={
                item.key === 'catalog'
                  ? handleCatalogClick
                  : opensWindow
                    ? handleCartClick
                    : undefined
              }
              // O cardápio restaura a própria posição na lista ao voltar.
              scroll={item.key === 'catalog' || opensWindow ? false : undefined}
            >
              <StorefrontNavItemContent
                active={active}
                cartItemCount={scopedCartItemCount}
                cartTotal={cartTotal}
                hasOrders={hasOrders}
                hideCartTotal={hideCartTotal}
                icon={item.icon}
                itemKey={item.key}
                label={item.label}
                onPendingChange={handlePendingChange}
              />
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
