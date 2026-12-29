'use client';
import { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/button';
import { completeOrderAction } from '@/features/orders/admin-actions';
import type { PaymentMethod } from '@/types';
type Holder = 'store' | 'courier';
export function useCashHolder() {
  const [open, show] = useState(false);
  const resolve = useRef<(holder?: Holder) => void>(() => {});
  function answer(holder?: Holder) {
    show(false);
    resolve.current(holder);
  }
  async function complete(input: {
    orderId: string;
    expectedVersion: number;
    method?: PaymentMethod;
  }) {
    const result = await completeOrderAction(input);
    if (result.success || !result.error.details?.some((d) => d.field === 'cashHolder'))
      return result;
    const cashHolder = await new Promise<Holder | undefined>((done) => {
      resolve.current = done;
      show(true);
    });
    if (!cashHolder)
      return { ...result, error: { ...result.error, message: 'A entrega continua em andamento.' } };
    return completeOrderAction({ ...input, cashHolder });
  }
  const dialog = (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) answer();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/40" />
        <Dialog.Content className="bg-surface fixed top-1/2 left-1/2 z-[81] w-[min(92%,25rem)] -translate-x-1/2 -translate-y-1/2 space-y-3 rounded-2xl p-5">
          <Dialog.Title className="text-lg font-bold">Com quem ficou o dinheiro?</Dialog.Title>
          <Dialog.Description>
            Somente o dinheiro que ficou com o entregador entra no acerto.
          </Dialog.Description>
          <Button className="min-h-12 w-full" onClick={() => answer('courier')}>
            Com o entregador
          </Button>
          <Button variant="outline" className="min-h-12 w-full" onClick={() => answer('store')}>
            Com a loja
          </Button>
          <Button variant="ghost" className="w-full" onClick={() => answer()}>
            Cancelar
          </Button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
  return { complete, dialog };
}
