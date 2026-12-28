'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn, formatCurrency } from '@/lib/utils';

import type { PosCartLine as CartLine } from '../pos-cart';
import type { Offer, Product } from '../pos-types';
import { missingChoiceLabel, OptionsFrame } from './options-frame';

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

  const incomplete = components
    .flatMap((component) =>
      component.product.optionGroups.map((group) => {
        const key = `${component.comboItemId}:${group.id}`;
        return { key, group, missing: group.minSelections - (options[key]?.length ?? 0) };
      }),
    )
    .find((entry) => entry.missing > 0);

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
    <OptionsFrame
      title={offer.name}
      closeLabel="Fechar opções do combo"
      open={open}
      onOpenChange={onOpenChange}
      missing={
        incomplete
          ? {
              targetId: `combo-group-${incomplete.key}`,
              label: missingChoiceLabel(incomplete.group.title, incomplete.missing),
            }
          : null
      }
      footer={
        <Button
          variant="inverse"
          className="h-12 w-full rounded-xl text-base"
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
      }
    >
      {offer.kind === 'FLEXIBLE_COMBO' ? (
        <div className="space-y-4">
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
                      className="accent-garrafa-900 size-5 shrink-0"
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

      <div className="space-y-5">
        {components.map((component) => (
          <section key={component.comboItemId} className="border-border rounded-xl border p-3">
            <h3 className="font-semibold">
              {component.quantity}× {component.product.name}
            </h3>
            {component.product.optionGroups.map((group) => {
              const key = `${component.comboItemId}:${group.id}`;
              return (
                <fieldset key={group.id} id={`combo-group-${key}`} className="mt-3 min-w-0">
                  <legend className="text-sm font-semibold">{group.title}</legend>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {group.options.map((option) => {
                      const checked = options[key]?.includes(option.id) ?? false;
                      return (
                        <label
                          key={option.id}
                          className={cn(
                            'border-border flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm',
                            checked && 'border-garrafa-900! bg-garrafa-50',
                          )}
                        >
                          <input
                            type={group.isMultiple ? 'checkbox' : 'radio'}
                            name={`combo-${key}`}
                            checked={checked}
                            onChange={() => toggle(component.comboItemId, group, option.id)}
                            className="accent-garrafa-900 size-5 shrink-0"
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
    </OptionsFrame>
  );
}
