import {
  isFlavorPricing,
  minimumFlavorGroupCharge,
  type OptionGroupPricingMode,
} from './option-pricing';

/**
 * Tamanho da pizza dentro do mesmo produto.
 *
 * Um grupo do tipo SIZE guarda os tamanhos (Pequena, Média, Grande). O tamanho
 * escolhido muda duas coisas nos grupos de sabores (média ou maior preço):
 * - o preço de cada sabor, quando o lojista definiu um preço para aquele tamanho;
 * - quantos sabores cabem, quando o tamanho tem `maxFlavors`.
 *
 * `applyPizzaSize` devolve os grupos já ajustados. Validação, cálculo e telas
 * seguem usando os grupos como sempre, sem saber que existe tamanho.
 */
export type OptionGroupKind = 'STANDARD' | 'SIZE';

export interface SizePriceInput {
  sizeOptionId: string;
  price: number;
}

export interface SizedOptionInput {
  id: string;
  price: number;
  maxFlavors?: number | null;
  sizePrices?: readonly SizePriceInput[];
}

export interface SizedGroupInput {
  id: string;
  kind?: OptionGroupKind;
  pricingMode?: OptionGroupPricingMode;
  isMultiple: boolean;
  minSelections: number;
  maxSelections: number;
  options: readonly SizedOptionInput[];
}

export function isSizeGroup(group: { kind?: OptionGroupKind | null }): boolean {
  return group.kind === 'SIZE';
}

/** Tamanho escolhido entre as opções marcadas, ou `null`. */
export function findSelectedSize<G extends SizedGroupInput>(
  groups: readonly G[],
  selectedOptionIds: Iterable<string>,
): G['options'][number] | null {
  const selected = new Set(selectedOptionIds);
  for (const group of groups) {
    if (!isSizeGroup(group)) continue;
    const size = group.options.find((option) => selected.has(option.id));
    if (size) return size;
  }
  return null;
}

/** Preço do sabor no tamanho; sem preço próprio, vale o preço do sabor. */
export function flavorPriceForSize(option: SizedOptionInput, sizeOptionId: string | null): number {
  if (!sizeOptionId) return option.price;
  return (
    option.sizePrices?.find((entry) => entry.sizeOptionId === sizeOptionId)?.price ?? option.price
  );
}

/** Grupos com o preço dos sabores e o limite de sabores do tamanho escolhido. */
export function applyPizzaSize<G extends SizedGroupInput>(
  groups: readonly G[],
  size: Pick<SizedOptionInput, 'id' | 'maxFlavors'> | null,
): G[] {
  if (!size) return [...groups];
  return groups.map((group) => {
    if (isSizeGroup(group) || !isFlavorPricing(group.pricingMode)) return group;
    const options = group.options.map((option) => ({
      ...option,
      price: flavorPriceForSize(option, size.id),
    }));
    if (!size.maxFlavors) return { ...group, options } as G;
    const maxSelections = size.maxFlavors;
    return {
      ...group,
      options,
      maxSelections,
      minSelections: Math.min(group.minSelections, maxSelections),
      isMultiple: maxSelections > 1,
    } as G;
  });
}

/** Atalho: encontra o tamanho marcado e ajusta os grupos. */
export function applySelectedPizzaSize<G extends SizedGroupInput>(
  groups: readonly G[],
  selectedOptionIds: Iterable<string>,
): G[] {
  return applyPizzaSize(groups, findSelectedSize(groups, selectedOptionIds));
}

/** Texto do tamanho para o cliente: "Até 3 sabores". */
export function sizeFlavorLimitLabel(maxFlavors: number | null | undefined): string | null {
  if (!maxFlavors) return null;
  return maxFlavors === 1 ? '1 sabor' : `Até ${maxFlavors} sabores`;
}

/**
 * Menor valor das opções obrigatórias, para o "a partir de" do cardápio.
 * Com tamanhos, considera o tamanho mais barato com os sabores mais baratos.
 */
export function minimumRequiredOptionsCharge(
  groups: readonly (SizedGroupInput & { isRequired: boolean })[],
): number {
  const flavorsMinimum = (list: readonly (SizedGroupInput & { isRequired: boolean })[]) =>
    list.reduce(
      (total, group) =>
        total +
        minimumFlavorGroupCharge({
          pricingMode: group.pricingMode ?? 'SUM',
          isRequired: group.isRequired,
          minSelections: group.minSelections,
          prices: group.options.map((option) => option.price),
        }),
      0,
    );
  const sizeGroup = groups.find(isSizeGroup);
  if (!sizeGroup || sizeGroup.options.length === 0) return flavorsMinimum(groups);
  return Math.min(
    ...sizeGroup.options.map((size) => size.price + flavorsMinimum(applyPizzaSize(groups, size))),
  );
}
