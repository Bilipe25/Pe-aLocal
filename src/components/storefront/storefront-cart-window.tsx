'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react';

import { StorefrontCartLoading } from '@/components/storefront/storefront-tab-loading';
import {
  offersDependOnModality,
  type CartFulfillmentOptions,
} from '@/features/storefront/cart-fulfillment';
import { CART_WINDOW_PARAM } from '@/features/storefront/cart-window';
import { hasSentOrder } from '@/features/storefront/order-sent';
import type { EffectiveStoreAvailability } from '@/features/stores/availability';
import { closeCartWindow, registerCartWindow } from '@/lib/navigation/cart-window';
import { selectCartItemCount, useCartStore } from '@/stores/cart-store';
import type { PublicStorefrontOfferDto, PublicStoreSchedulingDto } from '@/types/storefront';

type CartViewComponent = (typeof import('@/components/storefront/cart-view'))['CartView'];

let loadedCartView: CartViewComponent | null = null;

async function loadCartView() {
  const { CartView } = await import('@/components/storefront/cart-view');
  if (typeof window !== 'undefined') loadedCartView = CartView;
  return CartView;
}

// Fora do pacote do cardápio: quem só olha os produtos não baixa a sacola.
const LazyCartView = dynamic(loadCartView, {
  ssr: false,
  loading: () => <StorefrontCartLoading />,
});

/** Já baixada, a sacola aparece direto, sem o esqueleto piscar antes. */
function CartView(props: ComponentProps<CartViewComponent>) {
  const [View] = useState<typeof LazyCartView | CartViewComponent>(
    () => loadedCartView ?? LazyCartView,
  );
  return <View {...props} />;
}

interface StorefrontCartWindowProps {
  storeId: string;
  storeSlug: string;
  storeName: string;
  /** `null` até o navegador calcular o horário da loja. */
  availability: EffectiveStoreAvailability | null;
  scheduling: PublicStoreSchedulingDto | null;
  fulfillmentOptions: CartFulfillmentOptions;
  offers: PublicStorefrontOfferDto[];
}

/**
 * Sacola por cima do cardápio, aberta por `?sacola=1`. Usa só o que o cardápio já
 * trouxe, então abre sem esperar o servidor. Lê a URL no navegador: mantenha dentro
 * de `<Suspense>` para o cardápio continuar estático.
 */
export function StorefrontCartWindow({
  storeId,
  storeSlug,
  storeName,
  availability,
  scheduling,
  fulfillmentOptions,
  offers,
}: StorefrontCartWindowProps) {
  const open = useSearchParams().get(CART_WINDOW_PARAM) === '1';
  const itemCount = useCartStore(selectCartItemCount);
  const hasItems = itemCount > 0;
  // Veio aberta (link ou volta do checkout): aparece pronta, sem subir de novo.
  const [arrivedOpen, setArrivedOpen] = useState(open);
  if (arrivedOpen && !open) setArrivedOpen(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => registerCartWindow(), []);

  // Voltou de um pedido já enviado: a sacola que ficou no histórico não tem mais nada.
  const leftoverCart = open && arrivedOpen && !hasItems;
  useEffect(() => {
    if (leftoverCart && hasSentOrder()) closeCartWindow();
  }, [leftoverCart]);

  // Com itens na sacola a próxima parada é ela: o código chega antes do toque.
  useEffect(() => {
    if (!hasItems) return;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => void loadCartView(), { timeout: 3_000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(() => void loadCartView(), 1_000);
    return () => window.clearTimeout(timer);
  }, [hasItems]);

  const acceptingOrders = availability?.acceptingOrders ?? false;
  const options = useMemo<CartFulfillmentOptions>(
    () => ({
      ...fulfillmentOptions,
      // A previsão só vale com a loja recebendo pedidos.
      estimatedTime: acceptingOrders ? fulfillmentOptions.estimatedTime : null,
      offersDependOnModality: offersDependOnModality(offers),
    }),
    [acceptingOrders, fulfillmentOptions, offers],
  );
  const comboOffers = useMemo(
    () => offers.filter((offer) => offer.kind === 'COMBO' || offer.kind === 'FLEXIBLE_COMBO'),
    [offers],
  );
  const portalContainer =
    typeof document === 'undefined'
      ? undefined
      : (document.querySelector<HTMLElement>('.storefront-theme') ?? undefined);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && closeCartWindow()}>
      <Dialog.Portal container={portalContainer}>
        <Dialog.Overlay
          className="storefront-cart-window-overlay"
          data-instant={arrivedOpen || undefined}
        />
        <Dialog.Content
          className="storefront-cart-window"
          data-instant={arrivedOpen || undefined}
          onOpenAutoFocus={() => {
            const active = document.activeElement;
            returnFocusRef.current =
              active instanceof HTMLElement && active !== document.body ? active : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = returnFocusRef.current?.isConnected
              ? returnFocusRef.current
              : document.querySelector<HTMLElement>(
                  '.storefront-cart-fab-link, .storefront-bottom-nav [data-key="catalog"]',
                );
            target?.focus({ preventScroll: true });
          }}
          onInteractOutside={(event) => {
            // "Desfazer" fica no aviso, fora da janela: usá-lo não fecha a sacola.
            const target = event.detail.originalEvent.target;
            if (target instanceof Element && target.closest('[data-sonner-toaster]')) {
              event.preventDefault();
            }
          }}
        >
          <header className="storefront-cart-window-header">
            <div>
              <Dialog.Title>Sua sacola</Dialog.Title>
              <Dialog.Description>
                {hasItems ? `${itemCount} ${itemCount === 1 ? 'item' : 'itens'} · ` : ''}
                {storeName}
              </Dialog.Description>
            </div>
            <Dialog.Close aria-label="Fechar sacola">
              <X aria-hidden="true" />
            </Dialog.Close>
          </header>
          {availability ? (
            <CartView
              storeId={storeId}
              storeSlug={storeSlug}
              storeName={storeName}
              acceptingOrders={availability.acceptingOrders}
              unavailableReason={availability.reason}
              scheduling={scheduling}
              deliveryEnabled={options.deliveryEnabled}
              pickupEnabled={options.pickupEnabled}
              fulfillmentOptions={options}
              comboOffers={comboOffers}
              onClose={closeCartWindow}
            />
          ) : (
            <StorefrontCartLoading />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
