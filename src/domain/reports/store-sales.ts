/**
 * Vendas da loja, em centavos. É a única conta de "Vendas" do painel: Visão geral,
 * Histórico, Relatórios e IA usam estes números; as telas só mostram.
 *
 * Vendas = pedidos feitos no dia da loja, sem cancelados, sem devolvidos e sem Pix online
 * ainda não pago. Conta mesmo que falte receber. Inclui a taxa de entrega, já com cupom,
 * oferta e prêmio descontados. A taxa de serviço da mesa fica fora: ela só aparece no
 * dinheiro recebido, que é a conta do Fechamento (`domain/store-day/summary`).
 */
export interface StoreSales {
  orderCount: number;
  salesCents: number;
  completedCount: number;
  /** Parte das vendas que ainda não foi paga. */
  pendingCount: number;
  pendingCents: number;
  cancelledCount: number;
  cancelledCents: number;
  refundedCount: number;
  refundedCents: number;
}

export const NO_SALES: Readonly<StoreSales> = Object.freeze({
  orderCount: 0,
  salesCents: 0,
  completedCount: 0,
  pendingCount: 0,
  pendingCents: 0,
  cancelledCount: 0,
  cancelledCents: 0,
  refundedCount: 0,
  refundedCents: 0,
});

export function sumSales(parts: readonly StoreSales[]): StoreSales {
  const total: StoreSales = { ...NO_SALES };
  for (const part of parts) {
    for (const key of Object.keys(NO_SALES) as (keyof StoreSales)[]) total[key] += part[key];
  }
  return total;
}

/** Média por pedido: vendas ÷ pedidos. Nula sem pedidos. */
export function averageSaleCents({ orderCount, salesCents }: StoreSales) {
  return orderCount > 0 ? Math.round(salesCents / orderCount) : null;
}
