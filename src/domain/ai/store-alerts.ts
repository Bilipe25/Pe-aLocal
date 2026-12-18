// =============================================================================
// Alertas do dia (sem IA)
// =============================================================================
//
// Regras simples sobre os números que o painel já tem. Não gastam a cota de
// IA: a IA só entra se o lojista tocar em "Perguntar à IA" num alerta.

export type StoreAlertTone = 'warning' | 'info';

export interface StoreAlert {
  id: string;
  tone: StoreAlertTone;
  title: string;
  detail: string;
  href?: string;
  hrefLabel?: string;
  /** Pergunta pronta para o assistente (abre o painel e já pergunta). */
  askAi?: string;
}

export interface StoreAlertInput {
  /** Mais vendidos dos últimos 7 dias. */
  topProducts: Array<{ productId: string; name: string; quantity: number }>;
  /** Produtos que não estão à venda agora (pausados ou esgotados). */
  unavailable: Array<{ id: string; name: string; isSoldOut: boolean }>;
  /** Variação dos produtos nos últimos 7 dias contra os 7 anteriores. */
  movements: Array<{
    productId: string;
    name: string;
    currentQuantity: number;
    previousQuantity: number;
    direction: 'UP' | 'DOWN' | 'NEW';
    changePercent: number | null;
  }>;
  today: { operationalOrders: number; cancelledOrders: number; cancelledRatePercent: number };
  /** Avaliações de 1 ou 2 estrelas dos últimos 7 dias. */
  lowReviews: number;
}

export const STORE_ALERTS_MAX = 4;

export function buildStoreAlerts(input: StoreAlertInput): StoreAlert[] {
  const alerts: StoreAlert[] = [];
  const unavailable = new Map(input.unavailable.map((product) => [product.id, product]));

  // Um campeão de vendas fora do cardápio é venda perdida agora.
  const topMissing = input.topProducts
    .slice(0, 5)
    .filter((product) => product.quantity >= 3 && unavailable.has(product.productId));
  for (const product of topMissing.slice(0, 2)) {
    const state = unavailable.get(product.productId)?.isSoldOut ? 'esgotado' : 'pausado';
    alerts.push({
      id: `top-unavailable:${product.productId}`,
      tone: 'warning',
      title: `${product.name} está ${state}`,
      detail: `É um dos mais vendidos da semana (${product.quantity} vendidos). Se já tem, volte a vender.`,
      href: '/dashboard/catalog',
      hrefLabel: 'Abrir cardápio',
      askAi: `Volte a vender ${product.name}`,
    });
  }

  if (input.today.cancelledOrders >= 3 && input.today.cancelledRatePercent >= 20) {
    alerts.push({
      id: 'cancellations-today',
      tone: 'warning',
      title: `${input.today.cancelledOrders} pedidos cancelados hoje`,
      detail: `${Math.round(input.today.cancelledRatePercent)}% dos pedidos do dia. Vale ver o motivo de cada um.`,
      href: '/dashboard/orders',
      hrefLabel: 'Ver pedidos',
    });
  }

  if (input.lowReviews > 0) {
    alerts.push({
      id: 'low-reviews',
      tone: 'warning',
      title:
        input.lowReviews === 1
          ? '1 avaliação baixa esta semana'
          : `${input.lowReviews} avaliações baixas esta semana`,
      detail: 'Responder rápido mostra cuidado e ajuda o cliente a voltar.',
      href: '#avaliacoes',
      hrefLabel: 'Ver avaliações',
    });
  }

  // Queda grande de um produto que vendia bem (amostra mínima para não alarmar à toa).
  const falling = input.movements
    .filter(
      (movement) =>
        movement.direction === 'DOWN' &&
        movement.previousQuantity >= 6 &&
        movement.changePercent !== null &&
        movement.changePercent <= -40 &&
        !unavailable.has(movement.productId),
    )
    .sort(
      (a, b) => b.previousQuantity - b.currentQuantity - (a.previousQuantity - a.currentQuantity),
    );
  const drop = falling[0];
  if (drop) {
    alerts.push({
      id: `falling:${drop.productId}`,
      tone: 'info',
      title: `${drop.name} vendeu ${Math.abs(Math.round(drop.changePercent ?? 0))}% menos`,
      detail: `${drop.currentQuantity} nos últimos 7 dias, contra ${drop.previousQuantity} na semana anterior.`,
      askAi: `Por que as vendas de ${drop.name} caíram e o que posso fazer?`,
    });
  }

  return alerts.slice(0, STORE_ALERTS_MAX);
}
