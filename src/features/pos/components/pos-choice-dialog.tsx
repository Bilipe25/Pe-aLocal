'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

import { Button } from '@/components/ui/button';

/** Pergunta curta do PDV, com o que acontece em cada botão. A primeira opção é a principal. */
export function PosChoiceDialog({
  open,
  title,
  description,
  choices,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  choices: Array<{ label: string; onChoose: () => void }>;
  onClose: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
        <Dialog.Content className="bg-surface shadow-elevated fixed top-1/2 left-1/2 z-[60] w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl p-5">
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="text-xl font-bold">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-11 w-11 shrink-0"
                aria-label="Fechar"
              >
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="text-text-secondary mt-1 text-sm">
            {description}
          </Dialog.Description>
          <div className="mt-5 grid gap-2">
            {choices.map((choice, index) => (
              <Button
                key={choice.label}
                size="lg"
                variant={index === 0 ? 'default' : 'outline'}
                onClick={choice.onChoose}
              >
                {choice.label}
              </Button>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
