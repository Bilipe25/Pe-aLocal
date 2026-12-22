'use client';

import type { OrderModality, OrderPrintCopy } from '@prisma/client';
import { Bike, ChefHat, Printer, Ruler } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { DropdownMenuItem } from '@/components/ui/dropdown-menu';

import { readPaperWidth, rememberPaperWidth } from './paper';
import { printOrder } from './print-order';

export function OrderPrintMenuItems({
  orderId,
  modality,
  onPrinted,
}: {
  orderId: string;
  modality: OrderModality;
  onPrinted?: () => void;
}) {
  function print(copies: OrderPrintCopy[]) {
    printOrder(orderId, copies)
      .then(() => onPrinted?.())
      .catch((error: unknown) => {
        toast.error('Não foi possível imprimir o pedido.', {
          description: error instanceof Error ? error.message : 'Tente de novo.',
        });
      });
  }

  if (modality !== 'DELIVERY') {
    return (
      <DropdownMenuItem onSelect={() => print(['KITCHEN'])} className="min-h-11 gap-2">
        <Printer className="size-4" aria-hidden="true" /> Imprimir comanda
      </DropdownMenuItem>
    );
  }
  return (
    <>
      <DropdownMenuItem onSelect={() => print(['KITCHEN', 'COURIER'])} className="min-h-11 gap-2">
        <Printer className="size-4" aria-hidden="true" /> Imprimir as duas vias
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => print(['KITCHEN'])} className="min-h-11 gap-2">
        <ChefHat className="size-4" aria-hidden="true" /> Imprimir via da cozinha
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => print(['COURIER'])} className="min-h-11 gap-2">
        <Bike className="size-4" aria-hidden="true" /> Imprimir via do entregador
      </DropdownMenuItem>
    </>
  );
}

/** Largura da bobina deste computador, a mesma usada no PDV e na conta da mesa. */
export function PaperWidthMenuItem() {
  // Só existe com o menu aberto, então a leitura do aparelho nunca roda no servidor.
  const [paper, setPaper] = useState(readPaperWidth);
  const other = paper === '80' ? '58' : '80';
  return (
    <DropdownMenuItem
      className="min-h-11 gap-2"
      onSelect={(event) => {
        event.preventDefault();
        rememberPaperWidth(other);
        setPaper(other);
      }}
    >
      <Ruler className="size-4" aria-hidden="true" /> Papel de {paper} mm · usar {other} mm
    </DropdownMenuItem>
  );
}
