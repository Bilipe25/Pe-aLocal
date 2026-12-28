'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn, formatCurrency } from '@/lib/utils';

import type { PosCartLine as CartLine } from '../pos-cart';
import type { Offer, Product } from '../pos-types';

export function OfferDialog({
  offer,
  open,
  onOpenChange,
  onAdd,
}: {
  offer: Offer | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (line: CartLine) => void;
}) {
  const [choices, setChoices] = useState<Record<string, string>>(() =>
    offer?.kind === 'FLEXIBLE_COMBO'
      ? Object.fromEntries(offer.groups.map((group) => [group.groupId, group.choices[0]?.choiceId]))
      : {},
  );
  const [options, setOptions] = useState<Record<string, string[]>>({});

  if (!offer || (offer.kind !== 'COMBO' && offer.kind !== 'FLEXIBLE_COMBO')) return null;
  const components =
    offer.kind === 'COMBO'
      ? offer.components
      : offer.groups.flatMap((group) => {
          const selectedChoice = group.choices.find(
            (choice) => choice.choiceId === choices[group.groupId],
          );
          return selectedChoice
            ? [
                {
                  comboItemId: selectedChoice.choiceId,
                  quantity: group.quantity,
                  product: selectedChoice.product,
                },
              ]
            : [];
        });
  const valid =
    components.length >= 2 &&
    components.every((component) =>
      component.product.optionGroups.every((group) => {
        const count = options[`${component.comboItemId}:${group.id}`]?.length ?? 0;
        return count >= group.minSelections && count <= group.maxSelections;
      }),
    );

  function toggle(
    componentId: string,
    group: Pick<Product['optionGroups'][number], 'id' | 'isMultiple' | 'maxSelections'>,
    optionId: string,
  ) {
    const key = `${componentId}:${group.id}`;
    setOptions((current) => {
      const values = current[key] ?? [];
      if (values.includes(optionId)) {
        return { ...current, [key]: values.filter((id) => id !== optionId) };
      }
      return {
        ...current,
        [key]: group.isMultiple ? [...values, optionId].slice(-group.maxSelections) : [optionId],
      };
    });
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(20_18_15/0.55)]" />
        <Dialog.Content className="bg-surface fixed inset-x-3 top-1/2 z-50 max-h-[92dvh] -translate-y-1/2 overflow-y-auto rounded-2xl p-5 shadow-xl sm:inset-x-auto sm:left-1/2 sm:w-[42rem] sm:-translate-x-1/2">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-xl font-bold">{offer.name}</Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-1 text-sm">
                Monte o combo com as opções disponíveis.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Fechar configuração do combo">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>

          {offer.kind === 'FLEXIBLE_COMBO' ? (
            <div className="mt-5 space-y-4">
              {offer.groups.map((group) => (
                <fieldset key={group.groupId}>
                  <legend className="font-semibold">
                    {group.name} · {group.quantity}×
                  </legend>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {group.choices.map((choice) => (
                      <label
                        key={choice.choiceId}
                        className="border-border flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm"
                      >
                        <input
                          type="radio"
                          name={`combo-group-${group.groupId}`}
                          checked={choices[group.groupId] === choice.choiceId}
                          onChange={() =>
                            setChoices((current) => ({
                              ...current,
                              [group.groupId]: choice.choiceId,
                            }))
                          }
                          className="accent-brand-600"
                        />
                        <span className="flex-1">{choice.product.name}</span>
                        {choice.priceDelta > 0 ? (
                          <span className="font-mono text-xs">
                            +{formatCurrency(choice.priceDelta)}
                          </span>
                        ) : null}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
          ) : null}

          <div className="mt-5 space-y-5">
            {components.map((component) => (
              <section key={component.comboItemId} className="border-border rounded-xl border p-3">
                <h3 className="font-semibold">
                  {component.quantity}× {component.product.name}
                </h3>
                {component.product.optionGroups.map((group) => {
                  const key = `${component.comboItemId}:${group.id}`;
                  return (
                    <fieldset key={group.id} className="mt-3">
                      <legend className="text-sm font-semibold">{group.title}</legend>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {group.options.map((option) => {
                          const checked = options[key]?.includes(option.id) ?? false;
                          return (
                            <label
                              key={option.id}
                              className={cn(
                                'border-border flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm',
                                checked && 'border-brand-500 bg-brand-50',
                              )}
                            >
                              <input
                                type={group.isMultiple ? 'checkbox' : 'radio'}
                                name={`combo-${key}`}
                                checked={checked}
                                onChange={() => toggle(component.comboItemId, group, option.id)}
                                className="accent-brand-600"
                              />
                              {option.name}
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  );
                })}
              </section>
            ))}
          </div>

          <Button
            className="mt-5 w-full"
            size="lg"
            disabled={!valid}
            onClick={() => {
              onAdd({
                kind: 'COMBO',
                lineId: crypto.randomUUID(),
                comboId: offer.id,
                quantity: 1,
                components: components.map((component) => ({
                  comboItemId: component.comboItemId,
                  notes: '',
                  optionIds: component.product.optionGroups.flatMap(
                    (group) => options[`${component.comboItemId}:${group.id}`] ?? [],
                  ),
                })),
                label: offer.name,
                displayPrice: offer.offerPrice,
              });
              onOpenChange(false);
            }}
          >
            Adicionar combo · {formatCurrency(offer.offerPrice)}
          </Button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
