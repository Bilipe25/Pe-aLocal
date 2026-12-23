import { presentCartCombo } from '@/features/storefront/cart-offer-presentation';
import type { CartItem } from '@/stores/cart-store';
import type { CheckoutQuoteDto } from '@/types/storefront';

interface CartLineEstimate {
  unitPrice: number;
  /** `null` quando só o servidor sabe o valor (leve 3, pague 2 e parecidos). */
  total: number | null;
}

interface CartEstimate {
  lines: Map<string, CartLineEstimate>;
  subtotal: number | null;
  total: number | null;
}

const ITEM_OFFER_TYPES = ['PRODUCT_PROMOTION', 'QUANTITY_PROMOTION', 'BOGO'];

/** Mudou só a quantidade: o preço unitário que o servidor confirmou continua valendo. */
function sameConfiguration(item: CartItem, quotedItem: CartItem | undefined) {
  return (
    quotedItem !== undefined &&
    quotedItem.unitPrice === item.unitPrice &&
    quotedItem.selectedOptions === item.selectedOptions &&
    quotedItem.comboComponents === item.comboComponents
  );
}

function estimateLine(
  item: CartItem,
  quote: CheckoutQuoteDto | null,
  quotedItem: CartItem | undefined,
): CartLineEstimate {
  const local = { unitPrice: item.unitPrice, total: item.unitPrice * item.quantity };
  if (!quote || !sameConfiguration(item, quotedItem)) return local;

  if (item.kind === 'COMBO') {
    const { unitPrice } = presentCartCombo(
      item,
      quote.offerGroups?.find((group) => group.lineId === item.id),
      quote.lines,
    );
    return { unitPrice, total: Math.round(unitPrice * item.quantity) };
  }

  const line = quote.lines.find((candidate) => candidate.lineId === item.id);
  if (!line) return local;
  const offer = quote.adjustments?.find(
    (adjustment) => adjustment.lineId === item.id && ITEM_OFFER_TYPES.includes(adjustment.type),
  );
  const unitPrice = line.unitPrice - (offer?.amount ?? 0) / line.quantity;
  const dependsOnQuantity =
    offer !== undefined && offer.type !== 'PRODUCT_PROMOTION' && line.quantity !== item.quantity;
  return { unitPrice, total: dependsOnQuantity ? null : Math.round(unitPrice * item.quantity) };
}

function sumTotals(lines: Iterable<CartLineEstimate>) {
  let sum = 0;
  for (const line of lines) {
    if (line.total === null) return null;
    sum += line.total;
  }
  return sum;
}

/**
 * Valores para mostrar na hora em que o cliente muda a sacola, enquanto o servidor
 * confirma. Só devolve total quando a conta é certa: com cupom ou desconto que
 * dependa do conjunto, o total fica `null` em vez de mostrar um número errado.
 */
export function estimateCart({
  items,
  quote,
  quotedItems,
  couponCode,
  deliveryFee = quote?.deliveryFee ?? 0,
  sameModality = true,
}: {
  items: readonly CartItem[];
  quote: CheckoutQuoteDto | null;
  /** Itens como estavam quando `quote` foi calculado. */
  quotedItems: readonly CartItem[];
  couponCode: string | null;
  /** Taxa do bairro escolhido agora, quando `quote` ainda era para outro. */
  deliveryFee?: number;
  /** `false` quando `quote` era para entrega e agora é retirada, ou o contrário: o total espera o servidor. */
  sameModality?: boolean;
}): CartEstimate {
  const quotedById = new Map(quotedItems.map((item) => [item.id, item]));
  const lines = new Map(
    items.map((item) => [item.id, estimateLine(item, quote, quotedById.get(item.id))]),
  );
  const sum = sumTotals(lines.values());

  // Prova real: com os itens antigos, a conta precisa bater com a do servidor.
  const quotedSum = quote
    ? sumTotals(quotedItems.map((item) => estimateLine(item, quote, item)))
    : null;
  const reliable =
    !couponCode &&
    sum !== null &&
    (!quote || (quotedSum !== null && quotedSum + quote.deliveryFee === quote.total));

  return {
    lines,
    total: reliable && sameModality ? sum + deliveryFee : null,
    subtotal: reliable && !(quote && quote.discount > 0) ? sum : null,
  };
}
