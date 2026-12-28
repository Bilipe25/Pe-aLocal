'use client';

import { useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Loader2, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ConfirmDialogProps {
  /** Opcional quando o diálogo é aberto por fora (ex.: item de um menu). */
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  /** O que será afetado, entre a explicação e os botões. */
  children?: ReactNode;
  onConfirm: () => Promise<boolean | void> | boolean | void;
  destructive?: boolean;
  /** Enquanto faltar uma escolha dentro do diálogo. */
  confirmDisabled?: boolean;
  /** Cor do botão de confirmar, quando ele repete a cor da ação que abriu o diálogo. */
  confirmClassName?: string;
  pendingLabel?: string;
  /** Texto do botão que fecha sem confirmar. */
  cancelLabel?: string;
  portalToStorefrontTheme?: boolean;
}

export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel,
  children,
  onConfirm,
  destructive = false,
  confirmClassName,
  confirmDisabled = false,
  pendingLabel = 'Processando…',
  cancelLabel = 'Cancelar',
  portalToStorefrontTheme = false,
  open: controlledOpen,
  onOpenChange,
}: ConfirmDialogProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  function setOpen(nextOpen: boolean) {
    if (controlledOpen === undefined) setUncontrolledOpen(nextOpen);
    onOpenChange?.(nextOpen);
  }
  const [pending, setPending] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const portalContainer =
    !portalToStorefrontTheme || typeof document === 'undefined'
      ? undefined
      : (document.querySelector<HTMLElement>('.storefront-theme') ?? undefined);

  async function handleConfirm() {
    setPending(true);
    try {
      const confirmed = await onConfirm();
      if (confirmed !== false) setOpen(false);
    } finally {
      setPending(false);
    }
  }

  function handleOpenChange(nextOpen: boolean) {
    if (pending) return;
    setOpen(nextOpen);
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      {trigger ? <Dialog.Trigger asChild>{trigger}</Dialog.Trigger> : null}
      <Dialog.Portal container={portalContainer}>
        <Dialog.Overlay
          className="confirm-dialog-overlay panel-backdrop fixed inset-0 z-40 bg-[rgb(20_18_15/0.45)] backdrop-blur-[2px]"
          onClick={() => handleOpenChange(false)}
        />
        <Dialog.Content
          className="confirm-dialog-content bg-surface shadow-overlay panel-motion fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl p-5 focus:outline-none sm:p-6"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelRef.current?.focus();
          }}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 wrap-anywhere">
              <Dialog.Title className="confirm-dialog-title text-text-primary text-heading font-semibold">
                {title}
              </Dialog.Title>
              <Dialog.Description className="confirm-dialog-description text-text-secondary mt-2 text-sm">
                {description}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                className="confirm-dialog-close shrink-0"
                aria-label="Fechar confirmação"
                disabled={pending}
              >
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          {children ? <div className="mt-4">{children}</div> : null}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Dialog.Close asChild>
              <Button
                ref={cancelRef}
                variant="outline"
                className="confirm-dialog-cancel"
                disabled={pending}
              >
                {cancelLabel}
              </Button>
            </Dialog.Close>
            <Button
              variant={destructive ? 'destructive' : 'default'}
              className={cn('confirm-dialog-confirm', confirmClassName)}
              disabled={pending || confirmDisabled}
              aria-busy={pending}
              onClick={handleConfirm}
            >
              {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {pending ? pendingLabel : confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
