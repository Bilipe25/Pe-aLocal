import type { CartItem } from '@/stores/cart-store';
import type { CheckoutQuoteLineDto, CheckoutQuoteOfferGroupDto } from '@/types/storefront';

/** The quote owns combo totals and descriptions after repricing; local values are a loading fallback. */
export function presentCartCombo(
  item: CartItem,
  group: CheckoutQuoteOfferGroupDto | undefined,
  lines: readonly CheckoutQuoteLineDto[],
) {
  const quoted = group
    ? group.components.map((component) => lines.find((line) => line.lineId === component.lineId))
    : [];
  if (group && quoted.length > 0 && quoted.every((line) => line !== undefined)) {
    const total = quoted.reduce((sum, line) => sum + line.itemTotal, 0) - group.discountAmount;
    return {
      name: group.name,
      total,
      unitPrice: total / group.quantity,
      components: quoted.map((line) => ({
        name: [
          `${line.quantity / group.quantity}× ${line.productName}`,
          line.options.map((option) => option.name).join(', '),
          line.notes ? `Obs.: ${line.notes}` : '',
        ]
          .filter(Boolean)
          .join(' — '),
      })),
    };
  }
  return {
    name: item.productName,
    total: item.unitPrice * item.quantity,
    unitPrice: item.unitPrice,
    components: (item.comboComponents ?? []).map((component) => ({
      name: [
        `${component.quantity}× ${component.productName}`,
        component.selectedOptions.map((option) => option.name).join(', '),
        component.notes ? `Obs.: ${component.notes}` : '',
      ]
        .filter(Boolean)
        .join(' — '),
    })),
  };
}
