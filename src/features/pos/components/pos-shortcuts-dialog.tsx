'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

import { Button } from '@/components/ui/button';

const POS_SHORTCUTS: Array<[string, string]> = [
  ['/', 'Ir para a busca de produtos'],
  ['Enter', 'Na busca: lança o primeiro produto. No pagamento: confirma'],
  ['↑ ↓ ← →', 'Andar entre os produtos'],
  ['Esc', 'Limpar a busca, voltar ou fechar a janela'],
  ['F2', 'Ir para o pagamento ou confirmar'],
  ['Ctrl+Enter', 'O mesmo que F2'],
  ['Alt+1', 'Retirada'],
  ['Alt+2', 'Entrega'],
  ['Alt+3', 'Mesa'],
  ['Alt+H', 'Guardar o pedido para depois'],
  ['N', 'Na tela de pedido enviado: começar outro'],
  ['?', 'Mostrar estes atalhos'],
];

export function PosShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(20_18_15/0.55)]" />
        <Dialog.Content className="bg-surface fixed inset-x-3 top-1/2 z-50 max-h-[90dvh] -translate-y-1/2 overflow-y-auto rounded-2xl p-5 shadow-xl sm:inset-x-auto sm:left-1/2 sm:w-[30rem] sm:-translate-x-1/2">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-xl font-bold">Atalhos de teclado</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Fechar">
                <X />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Teclas para usar o PDV sem o mouse.
          </Dialog.Description>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {POS_SHORTCUTS.map(([keys, description]) => (
              <div key={keys} className="contents">
                <dt>
                  <kbd className="border-border bg-surface-secondary rounded border px-1.5 py-0.5 font-mono text-xs">
                    {keys}
                  </kbd>
                </dt>
                <dd>{description}</dd>
              </div>
            ))}
          </dl>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
