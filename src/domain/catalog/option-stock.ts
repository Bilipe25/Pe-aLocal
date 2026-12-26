// "Acabou hoje": o adicional sai de venda até uma data e volta sozinho, só pela
// comparação com o relógio. É separado do ativo/inativo do cadastro.

/** Do cache a data chega como texto. */
type Instant = Date | string | null | undefined;

export interface OptionStock {
  isAvailable?: boolean;
  archivedAt?: Date | null;
  unavailableUntil?: Instant;
}

export function isOptionOutToday(option: Pick<OptionStock, 'unavailableUntil'>, now: Date) {
  return Boolean(
    option.unavailableUntil && new Date(option.unavailableUntil).getTime() > now.getTime(),
  );
}

export function isOptionOnSale(option: OptionStock, now: Date) {
  return option.isAvailable !== false && !option.archivedAt && !isOptionOutToday(option, now);
}

interface StockGroup<Option> {
  isRequired: boolean;
  minSelections: number;
  options: Option[];
}

function minimumOptions(group: { isRequired: boolean; minSelections: number }) {
  return group.isRequired ? Math.max(1, group.minSelections) : group.minSelections;
}

/** Um grupo obrigatório ficou sem opções suficientes por causa do que acabou hoje. */
export function isBlockedByStock<Option extends OptionStock>(
  groups: readonly StockGroup<Option>[],
  now: Date,
) {
  return groups.some(
    (group) =>
      group.isRequired &&
      group.options.some((option) => isOptionOutToday(option, now)) &&
      group.options.filter((option) => isOptionOnSale(option, now)).length < minimumOptions(group),
  );
}

/**
 * Grupos como o cliente vê: sem o que acabou hoje. Um grupo opcional que ficou
 * sem opções para o mínimo também sai, porque não daria para completar.
 */
export function withoutOutOfStock<Option extends OptionStock, Group extends StockGroup<Option>>(
  groups: readonly (Group & { options: Option[] })[],
  now: Date,
) {
  return groups.flatMap((group) => {
    const options = group.options.filter((option) => !isOptionOutToday(option, now));
    if (options.length === group.options.length) return [group];
    if (!group.isRequired && options.length < Math.max(1, group.minSelections)) return [];
    return [{ ...group, options }];
  });
}

/** "Bacon", " bacon " e "BACON" são o mesmo adicional; "Bacon extra" não é. */
export function optionNameKey(name: string) {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
}
