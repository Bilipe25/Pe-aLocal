export interface ComboSelectionGroup {
  id: string;
  quantity: number;
  position: number;
  choices: { id: string; productId: string; priceDelta: number }[];
}

export interface RequestedComboComponent {
  comboItemId: string;
  groupId?: string;
  unitIndex?: number;
  notes: string;
  optionIds: string[];
}

/** V1 repeats one configuration per group; V2 supplies every unit explicitly. */
export function resolveComboSelection(
  groups: readonly ComboSelectionGroup[],
  components: readonly RequestedComboComponent[],
  intentVersion = 1,
) {
  if (groups.length < 2) return null;
  const resolved: {
    id: string;
    comboItemId: string;
    productId: string;
    quantity: number;
    position: number;
    priceDelta: number;
    notes: string;
    optionIds: string[];
  }[] = [];
  const used = new Set<number>();
  let position = 0;
  for (const group of groups) {
    const unitCount = intentVersion === 2 ? group.quantity : 1;
    for (let unitIndex = 0; unitIndex < unitCount; unitIndex += 1) {
      const matches = components.flatMap((requested, index) => {
        const choice = group.choices.find((candidate) => candidate.id === requested.comboItemId);
        if (
          !choice ||
          (intentVersion === 2 &&
            (requested.groupId !== group.id || requested.unitIndex !== unitIndex))
        )
          return [];
        return [{ requested, index, choice }];
      });
      if (matches.length !== 1 || used.has(matches[0].index)) return null;
      const { requested, index, choice } = matches[0];
      used.add(index);
      resolved.push({
        id: intentVersion === 2 ? `${group.id}:${unitIndex}:${choice.id}` : choice.id,
        comboItemId: choice.id,
        productId: choice.productId,
        quantity: intentVersion === 2 ? 1 : group.quantity,
        position: intentVersion === 2 ? position++ : group.position,
        priceDelta: choice.priceDelta,
        notes: requested.notes,
        optionIds: requested.optionIds,
      });
    }
  }
  return used.size === components.length ? resolved : null;
}
