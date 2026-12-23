'use client';

import { Check, TriangleAlert } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';

import { isFlavorPricing, optionGroupCharge } from '@/domain/catalog/option-pricing';
import { isSizeGroup, sizeFlavorLimitLabel } from '@/domain/catalog/pizza-sizes';
import { formatCurrency } from '@/lib/utils';
import type { SelectedOption } from '@/stores/cart-store';
import type { PublicStorefrontOptionGroupDto } from '@/types/storefront';

import { useStorefrontNewLook } from './storefront-look-context';
import { PIZZA_SLICE_OPACITIES, PizzaSplitPreview } from './pizza-split-preview';

/** A partir de quantos sabores vale mostrar a busca. */
const FLAVOR_SEARCH_THRESHOLD = 9;

const FRACTIONS: Record<number, string> = { 2: '½', 3: '⅓', 4: '¼' };

function searchable(text: string) {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR');
}

/** Regra do grupo em poucas palavras: "Escolha 1", "Opcional · até 4". */
function groupRuleLabel(group: PublicStorefrontOptionGroupDto, flavorPricing: boolean) {
  const max = group.maxSelections;
  const noun = flavorPricing ? (max === 1 ? ' sabor' : ' sabores') : '';
  if (!group.isRequired) return group.isMultiple ? `Opcional · até ${max}${noun}` : 'Opcional';
  if (!group.isMultiple) return `Escolha 1${noun}`;
  const min = Math.max(1, group.minSelections);
  return min === max ? `Escolha ${max}${noun}` : `Escolha de ${min} a ${max}${noun}`;
}

interface OptionGroupSelectorProps {
  group: PublicStorefrontOptionGroupDto;
  selected: SelectedOption[];
  onChange: (selected: SelectedOption[]) => void;
  /** Pizza com tamanhos e nenhum escolhido: o preço dos sabores ainda não vale. */
  pricesPending?: boolean;
  /** Visual novo: o cliente tentou adicionar sem responder este grupo. */
  showMissing?: boolean;
}

export function OptionGroupSelector({
  group,
  selected,
  onChange,
  pricesPending = false,
  showMissing = false,
}: OptionGroupSelectorProps) {
  const newLook = useStorefrontNewLook();
  const selectedIds = new Set(selected.map((option) => option.id));
  const instanceId = useId();
  const titleId = `option-group-${instanceId}-title`;
  const helpId = `option-group-${instanceId}-help`;
  const missingId = `option-group-${instanceId}-missing`;
  const flavorPricing = isFlavorPricing(group.pricingMode);
  const sizeGroup = isSizeGroup(group);
  const hidePrices = flavorPricing && pricesPending;
  const pricingHelp =
    group.pricingMode === 'AVERAGE'
      ? 'O preço é a média dos sabores escolhidos.'
      : group.pricingMode === 'HIGHEST'
        ? 'O preço é o do sabor mais caro escolhido.'
        : null;
  const hasHelp = newLook || group.isMultiple || pricingHelp !== null || hidePrices;

  // "Escolha 1" só repete a instrução que a loja já escreveu no grupo.
  const ruleIsRedundant = Boolean(group.description) && group.isRequired && !group.isMultiple;
  const ruleText = [
    ruleIsRedundant ? null : groupRuleLabel(group, flavorPricing),
    pricingHelp,
    hidePrices ? 'Escolha o tamanho para ver o preço de cada sabor.' : null,
  ]
    .filter((text): text is string => text !== null)
    .map((text) => text.replace(/\.$/, ''))
    .join('. ');

  // Grupo de sabores com mais de um sabor: mostra o progresso e como a pizza fica.
  const splitsFlavors = flavorPricing && group.isMultiple && group.maxSelections > 1;
  const required = group.isRequired ? Math.max(1, group.minSelections) : 0;
  // Enquanto faltam sabores, a fração já considera o mínimo (1 de 2 = ½).
  const parts = Math.max(selected.length, group.minSelections, 1);
  const fraction = FRACTIONS[parts] ?? (parts > 1 ? `1/${parts}` : null);
  const complete = selected.length > 0 && selected.length >= required;
  const full = selected.length >= group.maxSelections;
  // Grupo opcional que o cliente começou a preencher também tem um mínimo a cumprir.
  const needed = required || (selected.length > 0 ? group.minSelections : 0);
  const missingCount = Math.max(0, needed - selected.length);
  const isMissing = newLook && showMissing && missingCount > 0;
  const missingNoun = flavorPricing ? ['sabor', 'sabores'] : ['opção', 'opções'];
  const missingLabel =
    missingCount === 1 && selected.length === 0
      ? `Escolha ${flavorPricing ? 'um sabor' : 'uma opção'} para continuar`
      : `Escolha mais ${missingCount} ${missingNoun[missingCount === 1 ? 0 : 1]} para continuar`;

  const [search, setSearch] = useState('');
  const searchEnabled = flavorPricing && group.options.length >= FLAVOR_SEARCH_THRESHOLD;
  const term = searchEnabled ? searchable(search.trim()) : '';
  const visibleOptions = term
    ? group.options.filter((option) =>
        searchable(`${option.name} ${option.description ?? ''}`).includes(term),
      )
    : group.options;

  function handleToggle(option: SelectedOption) {
    if (group.isMultiple) {
      if (selectedIds.has(option.id)) {
        onChange(selected.filter((selectedOption) => selectedOption.id !== option.id));
      } else if (selected.length < group.maxSelections) {
        onChange([...selected, option]);
      }
      return;
    }

    onChange(selectedIds.has(option.id) && !group.isRequired ? [] : [option]);
  }

  function handleSingleChoiceKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const lastIndex = group.options.length - 1;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = index === lastIndex ? 0 : index + 1;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = index === 0 ? lastIndex : index - 1;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = lastIndex;
    }
    if (nextIndex === null) return;

    event.preventDefault();
    const nextOption = group.options[nextIndex];
    if (!nextOption) return;
    onChange([nextOption]);
    const radios =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    radios?.[nextIndex]?.focus();
  }

  return (
    <section
      className={newLook ? `storefront-option-group ${isMissing ? 'is-missing' : ''}` : 'py-3'}
      aria-labelledby={titleId}
      data-option-group={group.id}
    >
      {newLook ? (
        <>
          <div className="storefront-option-group-header">
            <div className="storefront-option-group-copy">
              <h3 id={titleId}>{group.title}</h3>
              <div id={helpId}>
                {group.description && <p>{group.description}</p>}
                {ruleText && <p>{ruleText}</p>}
              </div>
            </div>
            {complete && !group.isMultiple ? (
              <span className="storefront-option-group-badge is-done">
                <Check aria-hidden="true" />
                <span>{selected[0]?.name}</span>
              </span>
            ) : group.isRequired && selected.length === 0 ? (
              <span className="storefront-option-group-badge is-required">Obrigatório</span>
            ) : group.isMultiple ? (
              <span
                aria-live="polite"
                className={`storefront-option-group-badge ${complete && group.isRequired ? 'is-done' : ''}`}
              >
                {complete && group.isRequired && <Check aria-hidden="true" />}
                <span>
                  {selected.length} de {group.maxSelections}
                </span>
              </span>
            ) : null}
          </div>
          {isMissing && (
            <p id={missingId} role="alert" className="storefront-option-group-missing">
              <TriangleAlert aria-hidden="true" />
              {missingLabel}
            </p>
          )}
        </>
      ) : (
        <div className="mb-2 flex items-center justify-between">
          <div className="min-w-0 pr-2">
            <h3 id={titleId} className="text-tinta text-sm font-semibold">
              {group.title}
            </h3>
            {group.description && (
              <p className="text-text-muted text-sm break-words">{group.description}</p>
            )}
          </div>
          {splitsFlavors ? (
            <span
              aria-live="polite"
              className="storefront-selection-badge shrink-0 rounded-full px-2 py-0.5 text-sm font-semibold"
            >
              {complete ? '✓ ' : ''}
              {selected.length} de {group.maxSelections}
            </span>
          ) : group.isRequired ? (
            <span className="storefront-selection-badge shrink-0 rounded-full px-2 py-0.5 text-sm font-semibold">
              Obrigatório
            </span>
          ) : (
            <span className="text-text-muted shrink-0 text-sm">Opcional</span>
          )}
        </div>
      )}

      {hasHelp && !newLook && (
        <p id={helpId} className="text-text-muted mb-1.5 text-sm">
          {group.isMultiple &&
            (flavorPricing
              ? `${
                  group.minSelections === group.maxSelections
                    ? `Escolha ${group.maxSelections}`
                    : `Escolha até ${group.maxSelections}`
                } ${group.maxSelections === 1 ? 'sabor' : 'sabores'}. `
              : `Escolha até ${group.maxSelections}${
                  group.minSelections > 0 ? ` (mín. ${group.minSelections})` : ''
                } `)}
          {pricingHelp}
          {hidePrices && ' Escolha o tamanho para ver o preço de cada sabor.'}
        </p>
      )}

      {searchEnabled && (
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar sabor"
          aria-label={`Buscar em ${group.title}`}
          className="storefront-option-search border-tinta/15 bg-papel text-tinta focus-visible:ring-pimenta mb-2 min-h-11 w-full rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
        />
      )}
      {term && visibleOptions.length === 0 && (
        <p className="storefront-option-empty text-text-muted py-2 text-sm" role="status">
          Nenhum sabor com “{search.trim()}”.
        </p>
      )}

      <div
        className="storefront-option-list space-y-1"
        role={group.isMultiple ? 'group' : 'radiogroup'}
        aria-labelledby={titleId}
        aria-describedby={
          [isMissing && missingId, hasHelp && helpId].filter(Boolean).join(' ') || undefined
        }
        aria-invalid={isMissing || undefined}
        aria-required={!group.isMultiple && group.isRequired ? 'true' : undefined}
      >
        {visibleOptions.map((option, optionIndex) => {
          const isSelected = selectedIds.has(option.id);
          const reachedLimit =
            group.isMultiple && !isSelected && selected.length >= group.maxSelections;

          return (
            <button
              key={option.id}
              type="button"
              role={group.isMultiple ? 'checkbox' : 'radio'}
              aria-checked={isSelected}
              tabIndex={
                group.isMultiple
                  ? undefined
                  : isSelected || (selected.length === 0 && optionIndex === 0)
                    ? 0
                    : -1
              }
              disabled={reachedLimit}
              onClick={() => handleToggle(option)}
              onKeyDown={(event) => {
                if (!group.isMultiple) handleSingleChoiceKeyDown(event, optionIndex);
              }}
              className={`storefront-option-row flex min-h-11 w-full items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                isSelected ? 'storefront-selection-row text-tinta' : 'text-tinta hover:bg-tinta/5'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  // Caixa quadrada para múltipla escolha e círculo para escolha única.
                  // O raio é fixo porque o tema da loja arredonda os raios nomeados.
                  className={`storefront-option-mark flex shrink-0 items-center justify-center border-[1.5px] ${
                    splitsFlavors ? 'h-6 w-6 text-sm font-bold' : 'h-5 w-5'
                  } ${group.isMultiple && !splitsFlavors ? 'rounded-[0.3rem]' : 'rounded-full'} ${
                    isSelected ? 'storefront-selection-indicator' : 'border-tinta/30'
                  }`}
                >
                  {isSelected &&
                    (splitsFlavors && fraction ? (
                      fraction
                    ) : group.isMultiple ? (
                      <Check className="size-3.5" strokeWidth={3} />
                    ) : (
                      <span className="storefront-selection-mark h-2 w-2 rounded-full" />
                    ))}
                </span>
                {option.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={option.imageUrl}
                    alt=""
                    loading="lazy"
                    className="size-12 shrink-0 rounded-md object-cover"
                  />
                )}
                <span className="min-w-0 text-left">
                  <span className="block break-words">{option.name}</span>
                  {(option.description || (sizeGroup && option.maxFlavors)) && (
                    <span className="text-text-muted block text-sm leading-snug break-words">
                      {[
                        sizeGroup ? sizeFlavorLimitLabel(option.maxFlavors) : null,
                        option.description,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                </span>
              </span>
              {option.price > 0 && !hidePrices && (
                <span className="storefront-option-price text-text-muted shrink-0 pl-2 font-mono text-sm font-bold">
                  {flavorPricing ? '' : newLook ? '+ ' : '+'}
                  {formatCurrency(option.price)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {splitsFlavors && selected.length > 0 && (
        <div
          className="storefront-option-split border-tinta/10 text-tinta mt-2 flex items-center gap-3 rounded-lg border border-dashed p-3"
          role="status"
        >
          <PizzaSplitPreview parts={parts} filled={selected.length} />
          <div className="min-w-0">
            <ul className="text-tinta space-y-0.5 text-sm font-semibold">
              {selected.map((option, index) => (
                <li key={option.id} className="flex items-center gap-2 break-words">
                  <span
                    aria-hidden="true"
                    className="pizza-split-dot size-2.5 shrink-0 rounded-full"
                    style={{ opacity: PIZZA_SLICE_OPACITIES[index % PIZZA_SLICE_OPACITIES.length] }}
                  />
                  {`${fraction ? `${fraction} ` : ''}${option.name}`}
                </li>
              ))}
            </ul>
            <p className="text-text-muted mt-0.5 text-sm">
              {hidePrices && complete
                ? 'Escolha o tamanho para ver o preço.'
                : !complete
                  ? `Falta escolher ${required - selected.length === 1 ? '1 sabor' : `${required - selected.length} sabores`}.`
                  : `${formatCurrency(
                      optionGroupCharge(
                        group.pricingMode ?? 'SUM',
                        selected.map((option) => option.price),
                      ),
                    )}${full ? ' · Para trocar, desmarque um sabor.' : ''}`}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
