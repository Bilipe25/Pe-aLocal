'use client';

import type { OrderModality } from '@prisma/client';
import { Ban, ExternalLink, MoreHorizontal } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { OrderPrintMenuItems } from '@/features/printing/order-print-menu-items';

/**
 * Ações raras do cartão. A lista não carrega as permissões de cada pedido, então
 * cancelar e confirmar pagamento abrem o pedido, onde cada botão aparece só para
 * quem pode usá-lo.
 */
export function OrderCardMenu({
  orderId,
  orderNumber,
  modality,
  canCancel,
  onOpen,
}: {
  orderId: string;
  orderNumber: number;
  modality: OrderModality;
  /** Pedido encerrado só pode ser aberto ou reimpresso. */
  canCancel: boolean;
  onOpen: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Mais ações do pedido ${orderNumber}`}
          className="border-border bg-surface text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 flex size-12 shrink-0 items-center justify-center rounded-[0.625rem] border focus-visible:ring-2 focus-visible:outline-none xl:size-11"
        >
          <MoreHorizontal className="size-5" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuItem onSelect={onOpen} className="min-h-11 gap-2">
          <ExternalLink className="size-4" aria-hidden="true" /> Abrir pedido
        </DropdownMenuItem>
        <OrderPrintMenuItems orderId={orderId} modality={modality} />
        {canCancel ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={onOpen}
              className="text-error focus:text-error min-h-11 gap-2"
            >
              <Ban className="size-4" aria-hidden="true" /> Cancelar pedido…
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
