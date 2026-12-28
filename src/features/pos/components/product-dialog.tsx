'use client';

import { Minus, NotebookPen, Plus } from 'lucide-react';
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
import { missingChoiceLabel, OptionsFrame } from './options-frame';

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
  // Item sem opções só abre esta janela para escrever: a observação já vem aberta.
  const [showNotes, setShowNotes] = useState(
    Boolean(editing && (editing.notes || product?.optionGroups.length === 0)),
  );
  const [openedByTouch, setOpenedByTouch] = useState(false);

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
  const incomplete = optionGroups.find(
    (group) => (selected[group.id]?.length ?? 0) < group.minSelections,
  );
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
    <OptionsFrame
      title={product.name}
      closeLabel="Fechar opções do produto"
      open={open}
      onOpenChange={onOpenChange}
      missing={
        incomplete
          ? {
              targetId: `option-group-${incomplete.id}`,
              label: missingChoiceLabel(
                incomplete.title,
                incomplete.minSelections - (selected[incomplete.id]?.length ?? 0),
              ),
            }
          : null
      }
      footer={
        <div className="flex items-center gap-3">
          <div className="border-border-strong flex shrink-0 items-center rounded-xl border">
            <Button
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label="Diminuir quantidade"
              disabled={quantity === 1}
              onClick={() => setQuantity((value) => Math.max(1, value - 1))}
            >
              <Minus aria-hidden="true" />
            </Button>
            <span className="w-7 text-center font-bold tabular-nums">{quantity}</span>
            <Button
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label="Aumentar quantidade"
              onClick={() => setQuantity((value) => Math.min(99, value + 1))}
            >
              <Plus aria-hidden="true" />
            </Button>
          </div>
          <Button
            variant="inverse"
            className="h-12 min-w-0 flex-1 rounded-xl px-3 text-base"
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
      }
    >
      {optionGroups.map((group) => (
        <fieldset key={group.id} id={`option-group-${group.id}`} className="min-w-0">
          <legend className="text-text-primary flex w-full items-baseline justify-between gap-3 font-semibold">
            <span className="min-w-0 wrap-anywhere">{group.title}</span>
            <span className="text-text-secondary shrink-0 text-sm font-medium">
              {group.minSelections > 0
                ? `Escolha ${group.minSelections}${group.maxSelections > group.minSelections ? ` a ${group.maxSelections}` : ''}`
                : `Até ${group.maxSelections}`}
            </span>
          </legend>
          {group.description ? (
            <p className="text-text-secondary mt-1 text-sm">{group.description}</p>
          ) : null}
          <div className="mt-2 grid gap-2">
            {group.options.map((option) => {
              const checked = selected[group.id]?.includes(option.id) ?? false;
              return (
                <label
                  key={option.id}
                  className={cn(
                    'border-border-strong flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2 transition-colors',
                    checked && 'border-garrafa-900! bg-garrafa-50 ring-garrafa-900 ring-1',
                    option.outToday && 'bg-surface-tertiary text-text-secondary cursor-not-allowed',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <input
                      type={group.isMultiple ? 'checkbox' : 'radio'}
                      name={`option-${group.id}`}
                      checked={checked}
                      disabled={option.outToday}
                      onChange={() => toggleOption(group, option.id)}
                      className="accent-garrafa-900 size-5 shrink-0"
                    />
                    <span className="min-w-0 wrap-anywhere">
                      {option.name}
                      {isSizeGroup(group) && sizeFlavorLimitLabel(option.maxFlavors) ? (
                        <span className="text-text-secondary block text-xs">
                          {sizeFlavorLimitLabel(option.maxFlavors)}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  {option.outToday ? (
                    <span className="shrink-0 text-sm font-semibold">Acabou hoje</span>
                  ) : option.price > 0 ? (
                    <span className="text-text-secondary shrink-0 text-sm">
                      {isFlavorPricing(group.pricingMode) ? '' : '+ '}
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
        showNotes ? (
          <label className="block text-sm font-semibold">
            Observação
            <Textarea
              // Aberta por um toque: o foco vai para onde a pessoa vai escrever.
              autoFocus={openedByTouch}
              className="mt-2 text-base"
              maxLength={500}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Ex.: sem cebola"
            />
          </label>
        ) : (
          <button
            type="button"
            onClick={() => {
              setOpenedByTouch(true);
              setShowNotes(true);
            }}
            className="text-brand-700 focus-visible:ring-brand-600 flex min-h-11 items-center gap-2 rounded-lg font-semibold focus-visible:ring-2 focus-visible:outline-none"
          >
            <NotebookPen className="size-5" aria-hidden="true" /> Escrever observação
          </button>
        )
      ) : null}
    </OptionsFrame>
  );
}
