/**
 * Preço dos grupos de opções.
 *
 * - SUM: cada opção soma o próprio preço (adicionais, bordas, bebidas).
 * - AVERAGE: o grupo cobra a média dos preços escolhidos (pizza meio a meio).
 * - HIGHEST: o grupo cobra o maior preço escolhido (regra comum em pizzarias).
 *
 * O valor do grupo é repartido entre as opções escolhidas para que a soma
 * das opções do item continue igual ao que se cobra. Assim pedidos, recibos
 * e relatórios que somam `optionPrice` seguem corretos.
 */
export type OptionGroupPricingMode = 'SUM' | 'AVERAGE' | 'HIGHEST';

export const OPTION_GROUP_PRICING_MODES: readonly OptionGroupPricingMode[] = [
  'SUM',
  'AVERAGE',
  'HIGHEST',
];

export function isFlavorPricing(mode: OptionGroupPricingMode | null | undefined): boolean {
  return mode === 'AVERAGE' || mode === 'HIGHEST';
}

/** Quanto o grupo cobra pelas opções escolhidas, em centavos. */
export function optionGroupCharge(mode: OptionGroupPricingMode, prices: readonly number[]): number {
  if (prices.length === 0) return 0;
  const sum = prices.reduce((total, price) => total + price, 0);
  if (mode === 'AVERAGE') return Math.round(sum / prices.length);
  if (mode === 'HIGHEST') return Math.max(...prices);
  return sum;
}

/**
 * Parte do valor do grupo que cabe a cada opção, na mesma ordem de `prices`.
 * A soma do resultado é sempre igual a `optionGroupCharge(mode, prices)`.
 */
export function allocateOptionGroupCharge(
  mode: OptionGroupPricingMode,
  prices: readonly number[],
): number[] {
  if (mode === 'SUM') return [...prices];
  if (prices.length === 0) return [];
  const charge = optionGroupCharge(mode, prices);
  if (mode === 'HIGHEST') {
    const winner = prices.indexOf(Math.max(...prices));
    return prices.map((_, index) => (index === winner ? charge : 0));
  }
  const share = Math.floor(charge / prices.length);
  const remainder = charge - share * prices.length;
  return prices.map((_, index) => share + (index < remainder ? 1 : 0));
}

export interface PricedOptionInput {
  groupId: string;
  price: number;
}

/**
 * Reparte os preços de todas as opções de um item, grupo a grupo.
 * Devolve o preço efetivo de cada opção (mesma ordem) e o total.
 */
export function priceSelectedOptions<T extends PricedOptionInput>(
  options: readonly T[],
  modeForGroup: (groupId: string) => OptionGroupPricingMode,
): { prices: number[]; total: number } {
  const indexesByGroup = new Map<string, number[]>();
  options.forEach((option, index) => {
    const indexes = indexesByGroup.get(option.groupId) ?? [];
    indexes.push(index);
    indexesByGroup.set(option.groupId, indexes);
  });
  const prices = options.map((option) => option.price);
  for (const [groupId, indexes] of indexesByGroup) {
    const allocated = allocateOptionGroupCharge(
      modeForGroup(groupId),
      indexes.map((index) => options[index].price),
    );
    indexes.forEach((optionIndex, position) => {
      prices[optionIndex] = allocated[position];
    });
  }
  return { prices, total: prices.reduce((total, price) => total + price, 0) };
}

export function pricingModeLabel(mode: OptionGroupPricingMode): string {
  if (mode === 'AVERAGE') return 'Média dos sabores';
  if (mode === 'HIGHEST') return 'Maior preço entre os sabores';
  return 'Somar cada opção';
}

/**
 * Menor valor que um grupo de sabores obrigatório pode cobrar, para o
 * "a partir de" do cardápio. Grupos SUM ou opcionais não entram (0).
 */
export function minimumFlavorGroupCharge(group: {
  pricingMode: OptionGroupPricingMode;
  isRequired: boolean;
  minSelections: number;
  prices: readonly number[];
}): number {
  if (!group.isRequired || !isFlavorPricing(group.pricingMode) || group.prices.length === 0) {
    return 0;
  }
  const count = Math.min(group.prices.length, Math.max(1, group.minSelections));
  const cheapest = [...group.prices].sort((left, right) => left - right).slice(0, count);
  return optionGroupCharge(group.pricingMode, cheapest);
}

/**
 * Preços efetivos das opções escolhidas num formulário (modal do produto, PDV),
 * na ordem dos grupos. Cada opção volta com o preço que de fato será cobrado.
 */
export function priceGroupedSelections<O extends { price: number }>(
  groups: readonly { id: string; pricingMode?: OptionGroupPricingMode }[],
  selected: ReadonlyMap<string, readonly O[]>,
): O[] {
  return groups.flatMap((group) => {
    const options = selected.get(group.id) ?? [];
    const prices = allocateOptionGroupCharge(
      group.pricingMode ?? 'SUM',
      options.map((option) => option.price),
    );
    return options.map((option, index) => ({ ...option, price: prices[index] }));
  });
}

/** Valor total das opções escolhidas por id (PDV), respeitando o modo de cada grupo. */
export function selectedOptionIdsCharge(
  groups: readonly {
    pricingMode?: OptionGroupPricingMode;
    options: readonly { id: string; price: number }[];
  }[],
  optionIds: readonly string[],
): number {
  const chosen = new Set(optionIds);
  return groups.reduce(
    (total, group) =>
      total +
      optionGroupCharge(
        group.pricingMode ?? 'SUM',
        group.options.filter((option) => chosen.has(option.id)).map((option) => option.price),
      ),
    0,
  );
}
