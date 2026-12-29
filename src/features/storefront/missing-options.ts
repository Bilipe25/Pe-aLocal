import type { CartItem } from '@/stores/cart-store';
import type { CheckoutQuoteIssueDto } from '@/types/storefront';

export interface MissingOptionsChoice {
  names: string[];
  /** O mesmo item sem os adicionais, já com o novo preço; nulo se só dá para trocar. */
  itemWithout: Omit<CartItem, 'id'> | null;
  canSwap: boolean;
}

/**
 * O que o cliente pode fazer com um item cujo adicional acabou. Nada muda na
 * sacola aqui: quem escolhe é o cliente. Nulo quando o aviso já foi resolvido.
 */
export function missingOptionsChoice(
  item: CartItem,
  issues: readonly CheckoutQuoteIssueDto[],
): MissingOptionsChoice | null {
  const inCart = new Set(
    [item.selectedOptions, ...(item.comboComponents ?? []).map((part) => part.selectedOptions)]
      .flat()
      .map((option) => option.id),
  );
  const missing = issues.flatMap((issue) =>
    issue.missing?.options.some((option) => inCart.has(option.id)) ? [issue.missing] : [],
  );
  if (missing.length === 0) return null;

  const ids = new Set(missing.flatMap((entry) => entry.options.map((option) => option.id)));
  const keep = (option: { id: string }) => !ids.has(option.id);
  const saving = missing.reduce<number | null>(
    (sum, entry) =>
      sum === null || entry.savingWithout === null ? null : sum + entry.savingWithout,
    0,
  );
  // O id é da linha, não do item: fica de fora do que vai para a sacola.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, ...content } = item;
  return {
    names: [...new Set(missing.flatMap((entry) => entry.options.map((option) => option.name)))],
    canSwap: missing.every((entry) => entry.canSwap),
    itemWithout:
      saving === null
        ? null
        : {
            ...content,
            unitPrice: Math.max(0, item.unitPrice - saving),
            selectedOptions: item.selectedOptions.filter(keep),
            ...(item.comboComponents
              ? {
                  comboComponents: item.comboComponents.map((part) => ({
                    ...part,
                    selectedOptions: part.selectedOptions.filter(keep),
                  })),
                }
              : {}),
          },
  };
}
