'use client';

import { Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils';
import type { CheckoutQuoteDto } from '@/types/storefront';

import { describeCartLine, type PosCartLine } from '../pos-cart';
import type { Workspace } from '../pos-types';

/** Itens do pedido: tocar edita; com 1 unidade, o menos vira lixeira. */
export function PosOrderLines({
  cart,
  initialData,
  quote,
  onEdit,
  setCart,
}: {
  cart: PosCartLine[];
  initialData: Workspace;
  quote: CheckoutQuoteDto | undefined;
  onEdit: (line: PosCartLine) => void;
  setCart: (cart: PosCartLine[]) => void;
}) {
  // Vale só enquanto o pedido estiver como ficou depois de tirar o item.
  const [removed, setRemoved] = useState<{
    line: PosCartLine;
    index: number;
    cart: PosCartLine[];
  } | null>(null);
  const undo = removed && removed.cart === cart ? removed : null;

  function setQuantity(line: PosCartLine, quantity: number) {
    setCart(cart.map((item) => (item.lineId === line.lineId ? { ...item, quantity } : item)));
  }

  function remove(line: PosCartLine) {
    const rest = cart.filter((item) => item.lineId !== line.lineId);
    setRemoved({ line, index: cart.indexOf(line), cart: rest });
    setCart(rest);
  }

  const undoRow = undo ? (
    <li key="undo" className="flex items-center justify-between gap-3 py-3">
      <span role="status" className="text-text-secondary min-w-0 text-sm wrap-anywhere">
        {undo.line.label} saiu do pedido.
      </span>
      <Button
        variant="outline"
        className="min-h-11 shrink-0"
        // O botão tocado sumiu: o foco segue para cá em vez de se perder.
        autoFocus
        onClick={() => setCart(cart.toSpliced(undo.index, 0, undo.line))}
      >
        Desfazer
      </Button>
    </li>
  ) : null;

  if (cart.length === 0 && !undoRow) {
    return (
      <div className="text-text-secondary py-10 text-center">
        <ShoppingBag className="mx-auto h-8 w-8 opacity-45" aria-hidden="true" />
        <p className="mt-3 font-semibold">Pedido vazio</p>
        <p className="mt-1 text-sm">Toque em um produto para começar.</p>
      </div>
    );
  }

  const rows = cart.map((line) => {
    const description = describeCartLine(
      line,
      initialData.products,
      initialData.offers as Parameters<typeof describeCartLine>[2],
    );
    const editable = line.kind !== 'COMBO';
    const outToday = quote?.issues.filter(
      (issue) => issue.code === 'OPTION_UNAVAILABLE' && issue.lineId === line.lineId,
    );
    return (
      <li key={line.lineId} className="flex items-center gap-3 py-3">
        <button
          type="button"
          disabled={!editable}
          onClick={() => onEdit(line)}
          aria-label={editable ? `Editar ${line.label}` : undefined}
          className="focus-visible:ring-brand-600 enabled:hover:bg-surface-secondary -m-1 min-h-11 min-w-0 flex-1 rounded-lg p-1 text-left focus-visible:ring-2 focus-visible:outline-none disabled:cursor-default"
        >
          <span className="block leading-snug font-semibold wrap-anywhere">{line.label}</span>
          {description.details.length > 0 ? (
            <span className="text-text-secondary mt-0.5 block text-sm wrap-anywhere">
              {description.details.join(', ')}
            </span>
          ) : null}
          {outToday?.map((issue) => (
            <span
              key={issue.message}
              role="alert"
              className="text-error mt-0.5 block text-sm font-semibold wrap-anywhere"
            >
              {issue.message}{' '}
              {editable ? 'Toque para trocar ou tirar.' : 'Tire o combo para seguir.'}
            </span>
          ))}
          {description.notes.map((note) => (
            <span
              key={note}
              className="text-warning mt-0.5 block text-sm font-semibold wrap-anywhere"
            >
              Obs.: {note}
            </span>
          ))}
          <span className="mt-0.5 block text-sm font-semibold">
            {formatCurrency(line.displayPrice * line.quantity)}
          </span>
        </button>
        <div className="border-border flex shrink-0 items-center rounded-xl border">
          <Button
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label={line.quantity > 1 ? `Diminuir ${line.label}` : `Remover ${line.label}`}
            onClick={() =>
              line.quantity > 1 ? setQuantity(line, line.quantity - 1) : remove(line)
            }
          >
            {line.quantity > 1 ? <Minus aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
          </Button>
          <span
            className="min-w-6 text-center font-semibold"
            aria-label={`${line.quantity} de ${line.label}`}
            role="img"
          >
            {line.quantity}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label={`Aumentar ${line.label}`}
            disabled={line.quantity >= 99}
            onClick={() => setQuantity(line, line.quantity + 1)}
          >
            <Plus aria-hidden="true" />
          </Button>
        </div>
      </li>
    );
  });

  return (
    <ul className="divide-border divide-y" aria-label="Itens do pedido">
      {undo ? rows.toSpliced(undo.index, 0, undoRow!) : rows}
    </ul>
  );
}
