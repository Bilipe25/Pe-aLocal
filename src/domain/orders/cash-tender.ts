const BILLS = [500, 1_000, 2_000, 5_000, 10_000, 20_000];

/**
 * Valores maiores que o total que o cliente costuma entregar em dinheiro, em
 * centavos. Até R$ 100 são as próximas notas; acima, os próximos valores
 * redondos de R$ 50 e R$ 100.
 */
export function cashTenderOptions(total: number): number[] {
  if (total <= 0) return [];
  if (total < 10_000) return BILLS.filter((bill) => bill > total).slice(0, 2);
  const next = (step: number) => (Math.floor(total / step) + 1) * step;
  return [...new Set([next(5_000), next(10_000)])];
}
