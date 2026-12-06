import { addCents, multiplyCents } from '@/domain/money';

export interface ItemOfferRule {
  maxApplicationsPerOrder: number;
  productPrice: { fixedPrice: number } | null;
  quantityPrice: { requiredQuantity: number; groupFixedPrice: number } | null;
  bogo: { buyQuantity: number; getQuantity: number } | null;
}

/** Aggregate standalone units first; paid options never participate in the discount. */
export function calculateItemOfferDiscount(
  rule: ItemOfferRule,
  basePrice: number,
  quantity: number,
): {
  type: 'PRODUCT_PROMOTION' | 'QUANTITY_PROMOTION' | 'BOGO';
  applications: number;
  amount: number;
} {
  const groupQuantity = rule.productPrice
    ? 1
    : (rule.quantityPrice?.requiredQuantity ??
      (rule.bogo ? rule.bogo.buyQuantity + rule.bogo.getQuantity : 1));
  const applications = Math.min(Math.floor(quantity / groupQuantity), rule.maxApplicationsPerOrder);
  const type = rule.productPrice
    ? 'PRODUCT_PROMOTION'
    : rule.quantityPrice
      ? 'QUANTITY_PROMOTION'
      : rule.bogo
        ? 'BOGO'
        : 'PRODUCT_PROMOTION';
  if (applications === 0) return { type, applications, amount: 0 };
  let groupDiscount = 0;
  if (rule.productPrice) {
    groupDiscount = Math.max(0, basePrice - rule.productPrice.fixedPrice);
  } else if (rule.quantityPrice) {
    groupDiscount = Math.max(
      0,
      multiplyCents(basePrice, groupQuantity) - rule.quantityPrice.groupFixedPrice,
    );
  } else if (rule.bogo) {
    groupDiscount = multiplyCents(basePrice, rule.bogo.getQuantity);
  }
  return { type, applications, amount: multiplyCents(groupDiscount, applications) };
}

/** Stable largest-remainder allocation; sums exactly, independently of cart display order. */
export function allocateOfferDiscount(
  amount: number,
  lines: readonly { lineId: string; quantity: number }[],
) {
  const units = lines.reduce((total, line) => total + line.quantity, 0);
  if (units === 0) return [];
  const allocations = lines
    .map((line) => {
      const weighted = BigInt(amount) * BigInt(line.quantity);
      return {
        lineId: line.lineId,
        amount: Number(weighted / BigInt(units)),
        remainder: weighted % BigInt(units),
      };
    })
    .sort((left, right) =>
      left.remainder === right.remainder
        ? left.lineId.localeCompare(right.lineId)
        : left.remainder > right.remainder
          ? -1
          : 1,
    );
  let remaining = amount - allocations.reduce((total, line) => addCents(total, line.amount), 0);
  for (const allocation of allocations) {
    if (remaining-- <= 0) break;
    allocation.amount += 1;
  }
  return allocations
    .sort((left, right) => left.lineId.localeCompare(right.lineId))
    .map(({ lineId, amount: allocated }) => ({ lineId, amount: allocated }));
}
