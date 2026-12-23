'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, type CSSProperties } from 'react';

import { OrderPushInvite } from '@/components/pwa/order-push-subscription';
import { OrderSentCheck } from '@/components/storefront/order-sent-check';
import { WhatsAppGlyph } from '@/components/storefront/whatsapp-glyph';
import { dismissSentOrder, sentOrderCopy, type SentOrder } from '@/features/storefront/order-sent';
import { orderWhatsappUrl } from '@/lib/orders/order-whatsapp';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';

const whenLabel = { DELIVERY: 'Entrega', PICKUP: 'Retirada', DINE_IN: 'Na mesa' } as const;

/** Destino, em rem, e giro de cada papelzinho que sai do visto. */
const confetti = [
  [-6.5, -2.5, 200],
  [-4.75, -4.75, -160],
  [-2, -5.75, 240],
  [1.5, -6, -220],
  [4.5, -5, 180],
  [6.5, -2.75, -200],
  [6.75, 0.75, 150],
  [5, 3.25, -240],
  [-5.25, 3, 220],
  [-6.75, 0.5, -150],
] as const;

/** Confirmação em tela cheia, por cima do checkout e depois do acompanhamento. */
export function OrderSentScreen({ order }: { order: SentOrder }) {
  const pathname = usePathname();
  const { navigate } = useNavigationTransition();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const arrivedRef = useRef(false);
  const copy = sentOrderCopy(order);
  const onOrderPage = pathname === order.orderPath;

  // Com o pedido já carregado por baixo, o voltar do celular fecha a confirmação e
  // mostra o pedido, em vez de sair dele.
  useEffect(() => {
    if (!onOrderPage) {
      // Já esteve no pedido e saiu por outro caminho: a confirmação não o persegue.
      if (arrivedRef.current) dismissSentOrder();
      return;
    }
    if (!arrivedRef.current) {
      arrivedRef.current = true;
      window.history.pushState(null, '', window.location.href);
    }
    window.addEventListener('popstate', dismissSentOrder);
    return () => window.removeEventListener('popstate', dismissSentOrder);
  }, [onOrderPage]);

  const follow = () => {
    dismissSentOrder();
    // Desfaz a entrada criada acima, para o próximo voltar não parecer travado.
    if (arrivedRef.current) window.history.back();
  };
  const backToMenu = () => {
    dismissSentOrder();
    navigate(order.menuPath, { replace: true });
  };

  const whatsappUrl =
    order.whatsapp && order.whatsapp !== 'LOADING' ? orderWhatsappUrl(order.whatsapp, order) : null;

  const container = document.querySelector<HTMLElement>('.storefront-theme') ?? undefined;

  return (
    <Dialog.Root open onOpenChange={(open) => !open && follow()}>
      <Dialog.Portal container={container}>
        <Dialog.Content
          className="storefront-sent"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            titleRef.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <div className="storefront-sent-body">
            <div className="storefront-sent-party">
              {confetti.map(([x, y, turn]) => (
                <i
                  key={`${x}:${y}`}
                  aria-hidden="true"
                  style={
                    { '--x': `${x}rem`, '--y': `${y}rem`, '--turn': `${turn}deg` } as CSSProperties
                  }
                />
              ))}
              <OrderSentCheck />
            </div>
            <Dialog.Title ref={titleRef} tabIndex={-1}>
              {copy.title}
            </Dialog.Title>
            <Dialog.Description>{copy.text}</Dialog.Description>
            {(order.when || order.total) && (
              <dl>
                {order.when && (
                  <div>
                    <dt>{order.scheduled ? 'Agendado para' : whenLabel[order.modality]}</dt>
                    <dd>{order.when}</dd>
                  </div>
                )}
                {order.total && (
                  <div>
                    <dt>Total</dt>
                    <dd>
                      {order.total}
                      {order.paymentLabel && <span>{order.paymentLabel}</span>}
                    </dd>
                  </div>
                )}
              </dl>
            )}
            <OrderPushInvite
              publicToken={order.publicToken}
              storeSlug={order.storeSlug}
              publicVapidKey={order.publicVapidKey}
              modality={order.modality}
            />
          </div>
          <div className="storefront-sent-actions">
            <button type="button" className="storefront-primary-action" onClick={follow}>
              Acompanhar pedido
            </button>
            {(whatsappUrl || order.whatsapp === 'LOADING') && (
              // Sem endereço enquanto o pedido carrega por baixo: já ocupa o lugar, sem pular.
              <a
                className="storefront-sent-whatsapp"
                href={whatsappUrl ?? undefined}
                role="link"
                aria-disabled={!whatsappUrl || undefined}
                target="_blank"
                rel="noopener noreferrer"
              >
                <WhatsAppGlyph />
                Enviar pedido no WhatsApp
              </a>
            )}
            <button type="button" className="storefront-sent-menu" onClick={backToMenu}>
              Voltar ao cardápio
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
