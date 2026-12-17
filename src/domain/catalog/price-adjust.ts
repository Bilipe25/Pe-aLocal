export type PriceRounding = 'NONE' | 'END_90';

/**
 * Reajusta um preço em centavos por percentual. Com END_90, termina em ,90:
 * no aumento sobe para o próximo ,90 e no desconto desce para o ,90 anterior,
 * para o reajuste nunca ficar menor que o pedido. Nunca abaixo de R$ 0,90.
 */
export function adjustPriceCents(
  priceCents: number,
  percent: number,
  rounding: PriceRounding = 'NONE',
): number {
  if (priceCents <= 0) return 0;
  const raw = Math.round(priceCents * (1 + percent / 100));
  if (rounding === 'NONE') return Math.max(0, raw);
  const steps = (raw - 90) / 100;
  const reais = percent > 0 ? Math.ceil(steps) : Math.floor(steps);
  return Math.max(90, reais * 100 + 90);
}
