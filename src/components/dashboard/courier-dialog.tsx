'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Bike, Check, Loader2, X } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { getInitials } from '@/lib/utils';
import type { CourierOptionDTO } from '@/types/courier';

/** "Quem vai levar?": um toque no nome já conclui a escolha. */
export function CourierDialog({
  open,
  onOpenChange,
  orderNumber,
  couriers,
  currentId = null,
  noneLabel,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderNumber: number;
  couriers: CourierOptionDTO[];
  currentId?: string | null;
  /** Texto da opção sem entregador; ausente, a opção não aparece. */
  noneLabel?: string;
  onChoose: (courierId: string | null) => Promise<boolean>;
}) {
  const [choosing, setChoosing] = useState<string | null>(null);
  const busy = choosing !== null;

  async function choose(courierId: string | null) {
    setChoosing(courierId ?? '');
    try {
      if (await onChoose(courierId)) onOpenChange(false);
    } finally {
      setChoosing(null);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-backdrop fixed inset-0 z-50 bg-[rgb(20_18_15/0.45)] backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="bg-surface shadow-overlay panel-motion fixed top-1/2 left-1/2 z-50 flex max-h-[85dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl p-5 focus:outline-none sm:p-6"
        >
          <div className="flex items-center justify-between gap-4">
            <Dialog.Title className="text-text-primary text-heading font-semibold">
              Quem vai levar o #{orderNumber}?
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Fechar" disabled={busy}>
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <ul className="-mx-2 mt-3 min-h-0 space-y-1 overflow-y-auto overscroll-contain px-2 py-1">
            {couriers.map((courier) => (
              <li key={courier.id}>
                <button
                  type="button"
                  disabled={busy || courier.id === currentId}
                  onClick={() => void choose(courier.id)}
                  className="hover:bg-surface-secondary focus-visible:ring-brand-600 flex min-h-14 w-full items-center gap-3 rounded-xl px-2 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-default"
                >
                  <span
                    aria-hidden="true"
                    className="bg-success-light text-success grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold"
                  >
                    {getInitials(courier.name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-text-primary block truncate font-semibold">
                      {courier.name}
                    </span>
                    <span className="text-text-secondary block text-sm">
                      {describeLoad(courier.openDeliveries)}
                    </span>
                  </span>
                  {choosing === courier.id ? (
                    <Loader2 className="size-5 animate-spin" aria-label="Salvando" />
                  ) : courier.id === currentId ? (
                    <span className="text-text-secondary flex items-center gap-1 text-sm">
                      <Check className="size-4" aria-hidden="true" /> Atual
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
          {noneLabel ? (
            <Button
              variant="outline"
              className="mt-3 h-11 w-full"
              disabled={busy}
              onClick={() => void choose(null)}
            >
              {choosing === '' ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Bike aria-hidden="true" />
              )}
              {noneLabel}
            </Button>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function describeLoad(openDeliveries: number) {
  if (openDeliveries === 0) return 'Livre';
  return openDeliveries === 1 ? 'Com 1 entrega' : `Com ${openDeliveries} entregas`;
}
