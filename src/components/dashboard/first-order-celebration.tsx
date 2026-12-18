'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { PartyPopper } from 'lucide-react';

import { Button } from '@/components/ui/button';

const STORAGE_PREFIX = 'pedidolocal:first-order-celebrated:';

/** O pedido #1 de cada loja é o primeiro da vida dela: o contador começa em 1. */
export function isFirstStoreOrder(orderNumber: number) {
  return orderNumber === 1;
}

export function wasFirstOrderCelebrated(storeId: string) {
  try {
    return window.localStorage.getItem(`${STORAGE_PREFIX}${storeId}`) === '1';
  } catch {
    return false;
  }
}

export function markFirstOrderCelebrated(storeId: string) {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${storeId}`, '1');
  } catch {
    // Sem storage a comemoração só pode reaparecer; nada quebra.
  }
}

/**
 * Tela cheia de comemoração do primeiro pedido, com a dica do que fazer agora.
 * Aparece uma vez por loja neste aparelho.
 */
export function FirstOrderCelebration({
  open,
  onOpenOrder,
  onClose,
}: {
  open: boolean;
  onOpenOrder: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <Dialog.Portal>
        <Dialog.Overlay className="first-order-overlay fixed inset-0 z-50 bg-[rgb(20_18_15/0.5)]" />
        <Dialog.Content className="first-order-content bg-surface fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl p-6 text-center shadow-xl focus:outline-none">
          <div
            className="first-order-icon bg-brand-50 text-brand-600 mx-auto flex h-16 w-16 items-center justify-center rounded-full"
            aria-hidden="true"
          >
            <PartyPopper className="h-8 w-8" />
          </div>
          <Dialog.Title className="font-display text-text-primary mt-4 text-2xl font-extrabold">
            Seu primeiro pedido chegou!
          </Dialog.Title>
          <Dialog.Description className="text-text-secondary mt-2 text-sm leading-relaxed">
            Parabéns, sua loja está vendendo. Abra o pedido e toque em{' '}
            <strong className="text-text-primary">Aceitar pedido</strong>: o cliente é avisado na
            hora e acompanha cada etapa pelo celular.
          </Dialog.Description>
          <div className="mt-6 flex flex-col gap-2">
            <Button type="button" className="w-full" onClick={onOpenOrder}>
              Ver o pedido
            </Button>
            <Dialog.Close asChild>
              <Button type="button" variant="ghost" className="w-full">
                Fechar
              </Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
