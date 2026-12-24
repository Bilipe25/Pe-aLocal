'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { useMediaQuery } from '@/hooks/use-media-query';

/** Folha que sobe no celular e painel à direita, sem cobrir a lista, no computador. */
export function TeamPanel({
  title,
  description,
  detail,
  leading,
  onRequestClose,
  children,
}: {
  title: string;
  description: string;
  detail?: string | null;
  leading?: ReactNode;
  onRequestClose: () => void;
  children: ReactNode;
}) {
  const sidePanel = useMediaQuery('(min-width: 80rem)');

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onRequestClose()} modal={!sidePanel}>
      <Dialog.Portal>
        {sidePanel ? null : (
          <Dialog.Overlay className="panel-backdrop bg-tinta/50 fixed inset-0 z-40" />
        )}
        <Dialog.Content
          onInteractOutside={(event) => {
            if (sidePanel) event.preventDefault();
          }}
          className="bg-surface shadow-overlay xl:border-border fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-xl animate-[order-details-sheet-in_240ms_cubic-bezier(0.2,0.8,0.2,1)] flex-col overflow-hidden rounded-t-2xl focus:outline-none motion-reduce:animate-none xl:inset-y-0 xl:right-0 xl:left-auto xl:mx-0 xl:max-h-none xl:w-[26rem] xl:animate-none xl:rounded-none xl:border-l"
        >
          <header className="flex items-start gap-3 px-4 pt-4 pb-3 sm:px-5 sm:pt-5">
            {leading}
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-text-primary text-lg leading-6 font-semibold wrap-anywhere">
                {title}
              </Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-0.5 text-sm">
                {description}
              </Dialog.Description>
              {detail ? (
                <p className="text-text-secondary text-sm wrap-anywhere">{detail}</p>
              ) : null}
            </div>
            <Dialog.Close asChild>
              <Button variant="secondary" size="icon" className="rounded-full" aria-label="Fechar">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
