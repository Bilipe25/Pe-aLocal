'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { openCartWindow } from '@/lib/navigation/cart-window';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { useStorefrontCartHref } from '@/components/storefront/storefront-look-context';
import { Button } from '@/components/ui/button';
import {
  applyRepeatOrder,
  currentCartQuantity,
  describeRepeatIssues,
  fetchRepeatOrder,
  saveRepeatOrderNotice,
  type RepeatOrderMode,
  type RepeatOrderReference,
} from '@/features/storefront/repeat-order';

export const REPEAT_ORDER_LABEL = 'Pedir de novo';
export const REPEAT_ORDER_BUSY_LABEL = 'Montando a sacola…';

function unitsLabel(quantity: number) {
  return `${quantity} ${quantity === 1 ? 'item' : 'itens'}`;
}

interface PendingChoice {
  cartQuantity: number;
  resolve: (mode: RepeatOrderMode | null) => void;
}

/**
 * Um só "Pedir de novo" para toda a vitrine: revisa o pedido no servidor,
 * pergunta antes de mexer numa sacola que já tem itens, guarda na sacola o
 * aviso do que ficou de fora e leva o cliente até ela.
 */
export function useRepeatOrder({ storeId, storeSlug }: { storeId?: string; storeSlug: string }) {
  const { navigate, isNavigating } = useNavigationTransition();
  const cartHref = useStorefrontCartHref(encodeURIComponent(storeSlug));
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [navigatingKey, setNavigatingKey] = useState<string | null>(null);
  const [choice, setChoice] = useState<PendingChoice | null>(null);
  const busyRef = useRef(false);

  const repeat = useCallback(
    async (reference: RepeatOrderReference, key: string) => {
      if (!storeId || busyRef.current) return;
      busyRef.current = true;
      setBusyKey(key);
      try {
        const prepared = await fetchRepeatOrder({ storeSlug, reference });
        if (prepared.readyItems.length === 0) {
          toast.warning(
            prepared.issues.length > 0
              ? `Nenhum item pôde voltar para a sacola: ${describeRepeatIssues(prepared.issues)}.`
              : 'Este pedido não tem itens para repetir.',
          );
          return;
        }

        let mode: RepeatOrderMode = 'merge';
        const cartQuantity = currentCartQuantity(storeId, storeSlug);
        if (cartQuantity > 0) {
          const chosen = await new Promise<RepeatOrderMode | null>((resolve) =>
            setChoice({ cartQuantity, resolve }),
          );
          setChoice(null);
          if (!chosen) return;
          mode = chosen;
        }

        const result = applyRepeatOrder({ storeId, storeSlug, prepared, mode });
        saveRepeatOrderNotice(storeId, result);
        toast.success(
          result.issues.length > 0
            ? `${unitsLabel(result.addedQuantity)} na sacola. ${result.issues.length === 1 ? '1 ficou' : `${result.issues.length} ficaram`} de fora.`
            : `${unitsLabel(result.addedQuantity)} na sacola.`,
        );
        if (openCartWindow()) return;
        setNavigatingKey(key);
        navigate(cartHref);
      } catch {
        toast.error('Não foi possível montar a sacola agora. Tente de novo.');
      } finally {
        busyRef.current = false;
        setBusyKey(null);
      }
    },
    [cartHref, navigate, storeId, storeSlug],
  );

  const dialog: ReactNode = (
    <RepeatOrderChoiceDialog
      cartQuantity={choice?.cartQuantity ?? 0}
      open={choice !== null}
      onChoose={(mode) => choice?.resolve(mode)}
    />
  );

  // Continua girando no botão tocado até a sacola aparecer.
  return { repeat, busyKey: busyKey ?? (isNavigating ? navigatingKey : null), dialog };
}

function RepeatOrderChoiceDialog({
  open,
  cartQuantity,
  onChoose,
}: {
  open: boolean;
  cartQuantity: number;
  onChoose: (mode: RepeatOrderMode | null) => void;
}) {
  const portalContainer =
    typeof document === 'undefined'
      ? undefined
      : (document.querySelector<HTMLElement>('.storefront-theme') ?? undefined);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (!next ? onChoose(null) : undefined)}>
      <Dialog.Portal container={portalContainer}>
        <Dialog.Overlay className="confirm-dialog-overlay data-[state=open]:animate-fade fixed inset-0 z-40 bg-[rgb(20_18_15/0.45)] backdrop-blur-[2px]" />
        <Dialog.Content className="confirm-dialog-content bg-surface shadow-overlay data-[state=open]:animate-rise fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl p-5 focus:outline-none sm:p-6">
          <Dialog.Title className="confirm-dialog-title text-text-primary text-heading font-semibold">
            Sua sacola já tem {unitsLabel(cartQuantity)}
          </Dialog.Title>
          <Dialog.Description className="confirm-dialog-description text-text-secondary mt-2 text-sm">
            Quer juntar este pedido ao que já está lá ou trocar tudo por ele?
          </Dialog.Description>
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => onChoose('replace')}
            >
              Trocar pela deste pedido
            </Button>
            <Button
              type="button"
              className="storefront-primary-action w-full"
              onClick={() => onChoose('merge')}
            >
              Juntar com a sacola
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
