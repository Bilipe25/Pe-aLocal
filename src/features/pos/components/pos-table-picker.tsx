'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Check, Utensils, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import type { Workspace } from '../pos-types';

/** Mesa do pedido: a escolha fica numa janela, sem empurrar os produtos. */
export function PosTablePicker({
  tables,
  tableId,
  onSelect,
  open,
  onOpenChange,
}: {
  tables: Workspace['tables'];
  tableId: string | undefined;
  onSelect: (id: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const selected = tables.find((table) => table.id === tableId);
  if (tables.length === 0) {
    return (
      <p className="bg-warning-light text-warning rounded-xl p-3 text-sm font-semibold">
        A loja não tem mesa ativa.
      </p>
    );
  }
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="border-border-strong hover:bg-surface-secondary focus-visible:ring-brand-600 flex min-h-14 w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left focus-visible:ring-2 focus-visible:outline-none"
        >
          <Utensils className="size-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold wrap-anywhere">
              {selected?.label ?? 'Escolha a mesa'}
            </span>
            {selected ? (
              <span className="text-text-secondary block text-sm">
                {selected.session ? 'Em atendimento' : 'Livre'}
              </span>
            ) : null}
          </span>
          <span className="text-brand-700 shrink-0 text-sm font-semibold">
            {selected ? 'Trocar' : 'Escolher'}
          </span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(20_18_15/0.55)]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="bg-surface fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-2xl shadow-xl focus:outline-none sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:rounded-2xl"
        >
          <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-2 sm:px-5">
            <Dialog.Title className="text-xl font-bold">Escolha a mesa</Dialog.Title>
            <Dialog.Close asChild>
              <Button
                variant="secondary"
                size="icon"
                className="size-11 shrink-0 rounded-full"
                aria-label="Fechar a escolha de mesa"
              >
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <div className="grid min-h-0 grid-cols-2 gap-2 overflow-y-auto overscroll-contain px-4 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:grid-cols-3 sm:px-5">
            {tables.map((table) => (
              <button
                key={table.id}
                type="button"
                aria-pressed={tableId === table.id}
                onClick={() => {
                  onSelect(table.id);
                  onOpenChange(false);
                }}
                className={cn(
                  'border-border-strong bg-surface hover:bg-surface-secondary focus-visible:ring-brand-600 flex min-h-16 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left focus-visible:ring-2 focus-visible:outline-none',
                  tableId === table.id && 'border-garrafa-900! bg-garrafa-50',
                )}
              >
                <span className="min-w-0">
                  <strong className="block wrap-anywhere">{table.label}</strong>
                  <span className={cn('text-xs', table.session ? 'text-info' : 'text-success')}>
                    {table.session ? 'Em atendimento' : 'Livre'}
                  </span>
                </span>
                {tableId === table.id ? (
                  <Check className="size-5 shrink-0" aria-hidden="true" />
                ) : null}
              </button>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
