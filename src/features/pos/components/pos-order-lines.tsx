'use client';

import { Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils';
import type { CheckoutQuoteDto } from '@/types/storefront';

import { describeCartLine, type PosCartLine } from '../pos-cart';
import type { Workspace } from '../pos-types';

/** Itens do pedido: editar, mudar a quantidade e tirar. */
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
  setCart: Dispatch<SetStateAction<PosCartLine[]>>;
}) {
  return cart.length === 0 ? (
    <div className="text-text-secondary py-12 text-center">
      <ShoppingBag className="mx-auto h-8 w-8 opacity-45" aria-hidden="true" />
      <p className="mt-3 font-semibold">Pedido vazio</p>
      <p className="mt-1 text-sm">Toque em um produto para começar.</p>
    </div>
  ) : (
    <ul className="divide-border mt-3 divide-y">
      {cart.map((line) => {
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
          <li key={line.lineId} className="flex gap-3 py-3">
            <button
              type="button"
              disabled={!editable}
              onClick={() => onEdit(line)}
              aria-label={editable ? `Editar ${line.label}` : undefined}
              className="focus-visible:ring-brand-500 hover:bg-surface-secondary -m-1 min-w-0 flex-1 rounded-lg p-1 text-left focus-visible:ring-2 focus-visible:outline-none disabled:cursor-default disabled:hover:bg-transparent"
            >
              <span className="block font-semibold break-words">
                {line.quantity}× {line.label}
              </span>
              {description.details.length > 0 ? (
                <span className="text-text-secondary mt-0.5 block text-sm break-words">
                  {description.details.join(' · ')}
                </span>
              ) : null}
              {outToday?.map((issue) => (
                <span
                  key={issue.message}
                  role="alert"
                  className="text-error mt-0.5 block text-sm font-semibold break-words"
                >
                  {issue.message}{' '}
                  {editable ? 'Toque para trocar ou tirar.' : 'Tire o combo para seguir.'}
                </span>
              ))}
              {description.notes.map((note) => (
                <span
                  key={note}
                  className="text-warning mt-0.5 block text-sm font-semibold break-words"
                >
                  Obs.: {note}
                </span>
              ))}
              <span className="text-text-secondary mt-1 block font-mono text-sm">
                {formatCurrency(line.displayPrice * line.quantity)}
                {editable ? (
                  <span className="text-brand-700 ml-2 font-sans text-xs font-semibold whitespace-nowrap">
                    Toque para editar
                  </span>
                ) : null}
              </span>
            </button>
            <div className="flex items-center">
              <Button
                variant="ghost"
                size="icon"
                aria-label={line.quantity > 1 ? `Diminuir ${line.label}` : `Remover ${line.label}`}
                onClick={() =>
                  setCart((current) =>
                    current.flatMap((item) =>
                      item.lineId === line.lineId
                        ? item.quantity > 1
                          ? [{ ...item, quantity: item.quantity - 1 }]
                          : []
                        : [item],
                    ),
                  )
                }
              >
                <Minus />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Aumentar ${line.label}`}
                onClick={() =>
                  setCart((current) =>
                    current.map((item) =>
                      item.lineId === line.lineId
                        ? { ...item, quantity: Math.min(99, item.quantity + 1) }
                        : item,
                    ),
                  )
                }
              >
                <Plus />
              </Button>
              {/* Lixeira afastada do "+" para não remover sem querer. */}
              <span className="border-border mx-1.5 h-6 border-l" aria-hidden="true" />
              <Button
                variant="ghost"
                size="icon"
                className="text-error"
                aria-label={`Remover ${line.label}`}
                onClick={() =>
                  setCart((current) => current.filter((item) => item.lineId !== line.lineId))
                }
              >
                <Trash2 />
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
