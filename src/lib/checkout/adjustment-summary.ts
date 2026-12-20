/**
 * Agrupa os ajustes de preço por oferta, para mostrar cada desconto uma vez só,
 * mesmo quando o servidor reparte o valor entre várias linhas do pedido.
 */
export interface AdjustmentLike {
  type: string;
  label: string;
  amount: number;
  sourceId?: string | null;
}

export interface AdjustmentSummaryRow {
  key: string;
  type: string;
  label: string;
  amount: number;
}

export function summarizeAdjustments(
  adjustments: readonly AdjustmentLike[] | null | undefined,
  options: { exclude?: readonly string[] } = {},
): AdjustmentSummaryRow[] {
  const rows = new Map<string, AdjustmentSummaryRow>();
  for (const adjustment of adjustments ?? []) {
    if (adjustment.amount <= 0 || options.exclude?.includes(adjustment.type)) continue;
    const key = `${adjustment.type}:${adjustment.sourceId ?? adjustment.label}`;
    const current = rows.get(key);
    if (current) current.amount += adjustment.amount;
    else rows.set(key, { key, type: adjustment.type, label: adjustment.label, amount: adjustment.amount });
  }
  return [...rows.values()];
}

/** Valor que a entrega grátis cobriu (0 quando não houve). */
export function freeDeliveryAmount(adjustments: readonly AdjustmentLike[] | null | undefined) {
  return (adjustments ?? [])
    .filter((adjustment) => adjustment.type === 'FREE_DELIVERY')
    .reduce((total, adjustment) => total + adjustment.amount, 0);
}
