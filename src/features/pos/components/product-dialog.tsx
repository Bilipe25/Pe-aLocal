'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Minus, Plus, X } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { isFlavorPricing, selectedOptionIdsCharge } from '@/domain/catalog/option-pricing';
import {
  applySelectedPizzaSize,
  isSizeGroup,
  sizeFlavorLimitLabel,
} from '@/domain/catalog/pizza-sizes';
import { cn, formatCurrency } from '@/lib/utils';
import type { getStaffCatalog } from '@/server/services/pos-order.service';

import type { PosCartLine } from '../pos-cart';

type Product = Awaited<ReturnType<typeof getStaffCatalog>>['products'][number];
type CartLine = PosCartLine;

/** Opções, observação e quantidade de um produto: usada no PDV e na tela do garçom. */
export function ProductDialog({
  product,
  initialLine,
  open,
  onOpenChange,
  onAdd,
}: {
  product: Product | null;
  /** Linha do carrinho sendo editada: o diálogo abre com as escolhas dela. */
  initialLine?: CartLine | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (line: CartLine) => void;
}) {
  const editing = initialLine && initialLine.kind !== 'COMBO' ? initialLine : null;
  const [quantity, setQuantity] = useState(editing?.quantity ?? 1);
  const [chosen, setSelected] = useState<Record<string, string[]>>(() =>
    editing && product
      ? Object.fromEntries(
          product.optionGroups.map((group) => [
            group.id,
            editing.optionIds.filter((id) =>
              group.options.some((option) => option.id === id && !option.outToday),
            ),
          ]),
        )
      : {},
  );
  const [notes, setNotes] = useState(editing?.notes ?? '');

  if (!product) return null;
  // O adicional pode acabar com a janela aberta: deixa de contar na hora.
  const out = new Set(
    product.optionGroups.flatMap((group) =>
      group.options.flatMap((option) => (option.outToday ? [option.id] : [])),
    ),
  );
  const selected = Object.fromEntries(
    Object.entries(chosen).map(([groupId, ids]) => [groupId, ids.filter((id) => !out.has(id))]),
  );
  // Pizza com tamanhos: o tamanho vem primeiro e ajusta preço e limite dos sabores.
  const sizedGroups = applySelectedPizzaSize(product.optionGroups, Object.values(selected).flat());
  const optionGroups = [
    ...sizedGroups.filter(isSizeGroup),
    ...sizedGroups.filter((group) => !isSizeGroup(group)),
  ];
  const valid = optionGroups.every((group) => {
    const count = selected[group.id]?.length ?? 0;
    return count >= group.minSelections && count <= group.maxSelections;
  });
  const optionIds = optionGroups.flatMap((group) => selected[group.id] ?? []);
  const optionPrice = selectedOptionIdsCharge(optionGroups, optionIds);

  function toggleOption(group: Product['optionGroups'][number], optionId: string) {
    const allGroups = product!.optionGroups;
    setSelected((current) => {
      const values = (current[group.id] ?? []).filter((id) => !out.has(id));
      if (values.includes(optionId)) {
        return { ...current, [group.id]: values.filter((id) => id !== optionId) };
      }
      const next: Record<string, string[]> = {
        ...current,
        [group.id]: group.isMultiple
          ? [...values, optionId].slice(-group.maxSelections)
          : [optionId],
      };
      // Trocou para um tamanho menor: mantém só os sabores que cabem.
      if (isSizeGroup(group)) {
        for (const sized of applySelectedPizzaSize(allGroups, Object.values(next).flat())) {
          const flavors = next[sized.id] ?? [];
          if (flavors.length > sized.maxSelections) {
            next[sized.id] = flavors.slice(0, sized.maxSelections);
          }
        }
      }
      return next;
    });
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(20_18_15/0.55)]" />
        <Dialog.Content className="bg-surface fixed inset-x-3 top-1/2 z-50 max-h-[90dvh] -translate-y-1/2 overflow-y-auto rounded-2xl p-5 shadow-xl sm:inset-x-auto sm:left-1/2 sm:w-[38rem] sm:-translate-x-1/2">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-text-primary text-xl font-bold">
                {product.name}
              </Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-1 text-sm">
                Configure somente o necessário antes de adicionar ao pedido.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Fechar configuração do produto">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>

          <div className="mt-5 space-y-5">
            {optionGroups.map((group) => (
              <fieldset key={group.id}>
                <legend className="text-text-primary font-semibold">
                  {group.title}
                  <span className="text-text-secondary ml-2 text-xs font-medium">
                    {group.minSelections > 0
                      ? `Escolha ${group.minSelections}${group.maxSelections > group.minSelections ? ` a ${group.maxSelections}` : ''}`
                      : `Até ${group.maxSelections}`}
                  </span>
                </legend>
                {group.description ? (
                  <p className="text-text-secondary mt-1 text-sm">{group.description}</p>
                ) : null}
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {group.options.map((option) => {
                    const checked = selected[group.id]?.includes(option.id) ?? false;
                    return (
                      <label
                        key={option.id}
                        className={cn(
                          'border-border flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm transition-colors',
                          checked && 'border-brand-500 bg-brand-50',
                          option.outToday &&
                            'bg-surface-tertiary text-text-muted cursor-not-allowed',
                        )}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type={group.isMultiple ? 'checkbox' : 'radio'}
                            name={`option-${group.id}`}
                            checked={checked}
                            disabled={option.outToday}
                            onChange={() => toggleOption(group, option.id)}
                            className="accent-brand-600 h-4 w-4"
                          />
                          <span>
                            {option.name}
                            {isSizeGroup(group) && sizeFlavorLimitLabel(option.maxFlavors) ? (
                              <span className="text-text-secondary block text-xs">
                                {sizeFlavorLimitLabel(option.maxFlavors)}
                              </span>
                            ) : null}
                          </span>
                        </span>
                        {option.outToday ? (
                          <span className="text-text-secondary shrink-0 text-xs font-semibold">
                            Acabou hoje
                          </span>
                        ) : option.price > 0 ? (
                          <span className="font-mono text-xs">
                            {isFlavorPricing(group.pricingMode) ? '' : '+'}
                            {formatCurrency(option.price)}
                          </span>
                        ) : null}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}

            {product.allowNotes ? (
              <label className="block text-sm font-semibold">
                Observação
                <Textarea
                  className="mt-2"
                  maxLength={500}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Ex.: sem cebola"
                />
              </label>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="border-border flex items-center rounded-xl border">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Diminuir quantidade"
                  onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                >
                  <Minus aria-hidden="true" />
                </Button>
                <span className="w-10 text-center font-mono font-bold">{quantity}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Aumentar quantidade"
                  onClick={() => setQuantity((value) => Math.min(99, value + 1))}
                >
                  <Plus aria-hidden="true" />
                </Button>
              </div>
              <Button
                size="lg"
                className="grow px-4 sm:grow-0"
                disabled={!valid}
                onClick={() => {
                  onAdd({
                    kind: 'PRODUCT',
                    lineId: editing?.lineId ?? crypto.randomUUID(),
                    productId: product.id,
                    quantity,
                    notes,
                    optionIds,
                    label: product.name,
                    displayPrice: product.basePrice + optionPrice,
                  });
                  onOpenChange(false);
                }}
              >
                {editing ? 'Salvar' : 'Adicionar'} ·{' '}
                {formatCurrency((product.basePrice + optionPrice) * quantity)}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
