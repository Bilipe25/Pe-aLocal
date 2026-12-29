'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';

export interface MissingChoice {
  /** Id do grupo na tela, para levar a pessoa até ele. */
  targetId: string;
  label: string;
}

/** "Escolha: Ponto da carne". O título vem da loja, então não dá para pôr artigo. */
export function missingChoiceLabel(title: string, missing: number) {
  if (/^escolh/i.test(title.trim())) return title.trim();
  return `Escolha${missing > 1 ? ` ${missing}` : ''}: ${title.trim()}`;
}

/** Janela de opções: as escolhas rolam, o rodapé com o botão fica sempre à vista. */
export function OptionsFrame({
  title,
  closeLabel,
  open,
  onOpenChange,
  missing,
  footer,
  children,
}: {
  title: string;
  closeLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  missing: MissingChoice | null;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(20_18_15/0.55)]" />
        <Dialog.Content className="bg-surface fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-2xl shadow-xl focus:outline-none sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:rounded-2xl">
          <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-2 sm:px-5">
            <Dialog.Title className="text-text-primary min-w-0 pt-2 text-xl leading-tight font-bold wrap-anywhere">
              {title}
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button
                variant="secondary"
                size="icon"
                className="size-11 shrink-0 rounded-full"
                aria-label={closeLabel}
              >
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Escolha as opções e adicione ao pedido.
          </Dialog.Description>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-2 sm:px-5">
            {children}
          </div>
          <div className="border-border border-t px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5">
            <div role="status">
              {missing ? (
                <button
                  type="button"
                  className="text-warning focus-visible:ring-brand-600 mb-2 min-h-11 w-full rounded-lg text-left text-sm font-semibold wrap-anywhere focus-visible:ring-2 focus-visible:outline-none"
                  onClick={() => {
                    const group = document.getElementById(missing.targetId);
                    group?.scrollIntoView({ block: 'center' });
                    group?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus();
                  }}
                >
                  {missing.label}
                </button>
              ) : null}
            </div>
            {footer}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
